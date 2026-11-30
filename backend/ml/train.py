"""
Train the CommuteBuddy area-level traffic model on the Kaggle dataset.

Dataset : backend/data/kaggle/Banglore_traffic_Dataset.csv
Target  : Average Speed (km/h)
Features: area, road, weather, roadwork, weekday, month, is_weekend
          (strictly pre-trip features — NO contemporaneous leakage).

Why Average Speed and not Travel Time Index?
  Travel Time Index is censored at 1.5 for 58.5% of rows, and Congestion Level
  is censored at 100 for 43.5% of rows. Average Speed is continuous (20-89.8 km/h)
  and converts directly to severity = reference_speed / predicted_speed.

Split   : time-based — train on dates before 2024-01-01, test on dates >= 2024-01-01.
Models  : LinearRegression, Ridge, RandomForestRegressor,
          GradientBoostingRegressor + RandomizedSearchCV tuning.

Run:
    cd backend
    ./venv/bin/python -m ml.train
"""

from __future__ import annotations

import glob
import json
import os
import sys
import time
from datetime import datetime
from typing import Dict, List, Tuple

if __package__ in (None, ""):
    sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import LinearRegression, Ridge
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import RandomizedSearchCV, TimeSeriesSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from config import (
    FEATURE_LIST_PATH,
    FREE_FLOW_SPEED_KMPH,
    HOURLY_PROFILE_PATH,
    KAGGLE_DIR,
    METADATA_PATH,
    MODEL_PATH,
    MODELS_DIR,
    PREPROCESSOR_PATH,
    REPORTS_DIR,
    TRAIN_CUTOFF_DATE,
)
from database import Base, engine

# ---------------------------------------------------------------------------
# Strictly pre-trip feature contract (zero leakage)
# ---------------------------------------------------------------------------
CATEGORICAL_FEATURES = ["area", "road", "weather", "roadwork"]
NUMERIC_FEATURES = ["weekday", "month", "is_weekend"]
FEATURES = CATEGORICAL_FEATURES + NUMERIC_FEATURES
TARGET = "average_speed"

REQUIRED_RAW_COLUMNS = [
    "Date",
    "Area Name",
    "Road/Intersection Name",
    "Average Speed",
    "Weather Conditions",
    "Roadwork and Construction Activity",
]

RENAME = {
    "Date": "date",
    "Area Name": "area",
    "Road/Intersection Name": "road",
    "Average Speed": "average_speed",
    "Weather Conditions": "weather",
    "Roadwork and Construction Activity": "roadwork",
}

WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


# ---------------------------------------------------------------------------
# 1. Load + clean
# ---------------------------------------------------------------------------
def load_dataset() -> Tuple[pd.DataFrame, List[str]]:
    """Read CSVs in backend/data/kaggle and return a clean DataFrame."""
    files = sorted(glob.glob(os.path.join(KAGGLE_DIR, "*.csv")))
    if not files:
        raise FileNotFoundError(
            f"No CSV files found in {KAGGLE_DIR}. "
            "Place the Kaggle Bangalore traffic CSV there."
        )

    frames = []
    used_files = []
    for path in files:
        raw = pd.read_csv(path)
        raw.columns = [str(c).strip() for c in raw.columns]
        missing = [c for c in REQUIRED_RAW_COLUMNS if c not in raw.columns]
        if missing:
            print(f"[train] Skipping {os.path.basename(path)} (missing {missing})")
            continue
        frames.append(raw)
        used_files.append(os.path.basename(path))

    if not frames:
        raise RuntimeError(
            f"None of the Kaggle CSVs have required columns: {REQUIRED_RAW_COLUMNS}"
        )

    frame = pd.concat(frames, ignore_index=True)
    frame = frame.rename(columns=RENAME)

    frame["date"] = pd.to_datetime(frame["date"], errors="coerce")
    frame = frame.dropna(subset=["date", "area", "road", "average_speed"])
    frame = frame.drop_duplicates(subset=["date", "area", "road"])

    for column in ["area", "road", "weather", "roadwork"]:
        frame[column] = frame[column].astype(str).str.strip()

    frame["average_speed"] = pd.to_numeric(
        frame["average_speed"], errors="coerce"
    ).clip(lower=1.0, upper=120.0)
    frame["weather"] = frame["weather"].replace({"nan": "Clear"}).fillna("Clear")
    frame["roadwork"] = frame["roadwork"].replace({"nan": "No"}).fillna("No")

    # Strictly pre-trip calendar features
    frame["weekday"] = frame["date"].dt.day_of_week  # 0 = Monday
    frame["month"] = frame["date"].dt.month
    frame["is_weekend"] = (frame["weekday"] >= 5).astype(int)

    frame = frame.dropna(subset=FEATURES + [TARGET])
    frame = frame.sort_values(["date", "area", "road"]).reset_index(drop=True)

    print(f"[train] Loaded {len(frame):,} rows from {', '.join(used_files)}")
    print(
        f"[train] Date range: {frame['date'].min().date()} -> "
        f"{frame['date'].max().date()}"
    )
    return frame, used_files


# ---------------------------------------------------------------------------
# 2. Time-based split
# ---------------------------------------------------------------------------
def time_split(frame: pd.DataFrame) -> Tuple[pd.DataFrame, pd.DataFrame]:
    cutoff = pd.Timestamp(TRAIN_CUTOFF_DATE)
    train = frame[frame["date"] < cutoff].copy()
    test = frame[frame["date"] >= cutoff].copy()

    if len(train) < 100 or len(test) < 50:
        unique_dates = np.array(sorted(frame["date"].unique()))
        split_index = max(int(len(unique_dates) * 0.8), 1)
        cutoff = pd.Timestamp(unique_dates[split_index])
        train = frame[frame["date"] < cutoff].copy()
        test = frame[frame["date"] >= cutoff].copy()

    train = train.sort_values("date").reset_index(drop=True)
    test = test.sort_values("date").reset_index(drop=True)
    print(
        f"[train] Train: {len(train):,} rows "
        f"({train['date'].min().date()} -> {train['date'].max().date()})"
    )
    print(
        f"[train] Test : {len(test):,} rows "
        f"({test['date'].min().date()} -> {test['date'].max().date()})"
    )
    return train, test


# ---------------------------------------------------------------------------
# 3. Preprocessing + models
# ---------------------------------------------------------------------------
def build_preprocessor() -> ColumnTransformer:
    return ColumnTransformer(
        transformers=[
            (
                "cat",
                OneHotEncoder(handle_unknown="ignore", sparse_output=False),
                CATEGORICAL_FEATURES,
            ),
            ("num", "passthrough", NUMERIC_FEATURES),
        ],
        remainder="drop",
        verbose_feature_names_out=True,
    )


def baseline_models() -> Dict[str, object]:
    return {
        "LinearRegression": LinearRegression(),
        "Ridge": Ridge(alpha=1.0),
        "RandomForest": RandomForestRegressor(
            n_estimators=200,
            max_depth=10,
            min_samples_leaf=4,
            random_state=42,
            n_jobs=-1,
        ),
        "GradientBoosting": GradientBoostingRegressor(
            n_estimators=150,
            learning_rate=0.05,
            max_depth=3,
            random_state=42,
        ),
    }


def make_pipeline(model) -> Pipeline:
    return Pipeline(
        steps=[("preprocess", build_preprocessor()), ("model", model)]
    )


def cross_validated_mae(
    pipeline: Pipeline,
    X: pd.DataFrame,
    y: pd.Series,
    n_splits: int = 3,
) -> Tuple[float, float]:
    splitter = TimeSeriesSplit(n_splits=n_splits)
    scores = []
    for train_index, valid_index in splitter.split(X):
        fold_model = clone(pipeline)
        fold_model.fit(X.iloc[train_index], y.iloc[train_index])
        predictions = fold_model.predict(X.iloc[valid_index])
        scores.append(mean_absolute_error(y.iloc[valid_index], predictions))
    return float(np.mean(scores)), float(np.std(scores))


def evaluate(pipeline: Pipeline, X_test: pd.DataFrame, y_test: pd.Series) -> dict:
    predictions = pipeline.predict(X_test)
    return {
        "mae": round(float(mean_absolute_error(y_test, predictions)), 3),
        "rmse": round(float(root_mean_squared_error(y_test, predictions)), 3),
        "r2": round(float(r2_score(y_test, predictions)), 4),
    }


# ---------------------------------------------------------------------------
# 4. Hyperparameter tuning
# ---------------------------------------------------------------------------
def tuning_grid(model_name: str) -> dict:
    if model_name == "RandomForest":
        return {
            "model__n_estimators": [150, 200, 300],
            "model__max_depth": [6, 8, 12, None],
            "model__min_samples_leaf": [2, 4, 8],
            "model__max_features": ["sqrt", 0.5, None],
        }
    return {
        "model__n_estimators": [100, 150, 250],
        "model__learning_rate": [0.02, 0.05, 0.08],
        "model__max_depth": [2, 3, 4],
        "model__subsample": [0.8, 0.9, 1.0],
        "model__min_samples_leaf": [2, 4, 8],
    }


def tune_model(
    model_name: str,
    base_model,
    X_train: pd.DataFrame,
    y_train: pd.Series,
) -> Tuple[Pipeline, dict]:
    pipeline = make_pipeline(base_model)
    search = RandomizedSearchCV(
        pipeline,
        param_distributions=tuning_grid(model_name),
        n_iter=12,
        scoring="neg_mean_absolute_error",
        cv=TimeSeriesSplit(n_splits=3),
        random_state=42,
        n_jobs=-1,
        refit=True,
        verbose=0,
    )
    started = time.time()
    search.fit(X_train, y_train)
    elapsed = round(time.time() - started, 1)
    cv_mae = round(float(-search.best_score_), 3)
    print(
        f"[train] Tuned {model_name}: CV MAE {cv_mae} km/h "
        f"({elapsed}s) params={search.best_params_}"
    )
    return search.best_estimator_, {
        "cv_mae": cv_mae,
        "params": search.best_params_,
        "tuning_seconds": elapsed,
    }


# ---------------------------------------------------------------------------
# 5. Feature importance
# ---------------------------------------------------------------------------
def clean_feature_name(name: str) -> str:
    if name.startswith("cat__"):
        rest = name[len("cat__") :]
        feature, _, value = rest.partition("_")
        return f"{feature}: {value}"
    if name.startswith("num__"):
        return name[len("num__") :]
    return name


def feature_importance(pipeline: Pipeline) -> List[dict]:
    model = pipeline.named_steps["model"]
    preprocessor = pipeline.named_steps["preprocess"]
    names = [clean_feature_name(n) for n in preprocessor.get_feature_names_out()]

    if hasattr(model, "feature_importances_"):
        values = np.asarray(model.feature_importances_).ravel()
    elif hasattr(model, "coef_"):
        values = np.abs(np.asarray(model.coef_).ravel())
    else:
        values = np.zeros(len(names))

    if len(values) != len(names):
        size = min(len(values), len(names))
        values, names = values[:size], names[:size]

    pairs = sorted(zip(names, values), key=lambda item: item[1], reverse=True)
    return [
        {"feature": name, "importance": round(float(value), 5)}
        for name, value in pairs
    ]


# ---------------------------------------------------------------------------
# 6. Charts (lazy matplotlib import so API startup stays fast)
# ---------------------------------------------------------------------------
def save_charts(
    results: List[dict],
    best_pipeline: Pipeline,
    X_test: pd.DataFrame,
    y_test: pd.Series,
    frame: pd.DataFrame,
    importance: List[dict],
) -> List[str]:
    os.environ.setdefault("MPLCONFIGDIR", "/tmp/matplotlib")
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plt.rcParams.update(
        {
            "figure.facecolor": "white",
            "axes.facecolor": "white",
            "axes.edgecolor": "#cbd5e1",
            "axes.labelcolor": "#334155",
            "xtick.color": "#475569",
            "ytick.color": "#475569",
            "font.size": 10,
            "axes.titlesize": 13,
            "axes.titleweight": "bold",
        }
    )

    os.makedirs(REPORTS_DIR, exist_ok=True)
    saved = []

    # 1. Model comparison
    names = [row["name"] for row in results]
    cv_values = [row["cv_mae"] for row in results]
    test_values = [row["test_mae"] for row in results]
    x = np.arange(len(names))
    width = 0.38
    fig, ax = plt.subplots(figsize=(10, 5))
    ax.bar(x - width / 2, cv_values, width, label="CV MAE", color="#0ea5e9")
    ax.bar(x + width / 2, test_values, width, label="Test MAE", color="#0d9488")
    ax.set_xticks(x)
    ax.set_xticklabels(names, rotation=20, ha="right")
    ax.set_ylabel("MAE (km/h, lower is better)")
    ax.set_title("Model comparison — pre-trip average speed prediction")
    ax.legend(frameon=False)
    ax.grid(axis="y", alpha=0.25)
    fig.tight_layout()
    path = os.path.join(REPORTS_DIR, "model_comparison.png")
    fig.savefig(path, dpi=150)
    plt.close(fig)
    saved.append(os.path.basename(path))

    # 2. Feature importance
    top = importance[:15][::-1]
    labels = [row["feature"] for row in top]
    values = [row["importance"] for row in top]
    fig, ax = plt.subplots(figsize=(9, 6))
    ax.barh(labels, values, color="#14b8a6")
    ax.set_xlabel("Importance")
    ax.set_title("Top pre-trip feature importances")
    ax.grid(axis="x", alpha=0.25)
    fig.tight_layout()
    path = os.path.join(REPORTS_DIR, "feature_importance.png")
    fig.savefig(path, dpi=150)
    plt.close(fig)
    saved.append(os.path.basename(path))

    # 3. Actual vs predicted
    predictions = best_pipeline.predict(X_test)
    fig, ax = plt.subplots(figsize=(6.5, 6.5))
    ax.scatter(y_test, predictions, s=12, alpha=0.35, color="#0ea5e9")
    low = min(float(y_test.min()), float(predictions.min()))
    high = max(float(y_test.max()), float(predictions.max()))
    ax.plot([low, high], [low, high], "--", color="#ef4444", linewidth=1.5)
    ax.set_xlabel("Actual average speed (km/h)")
    ax.set_ylabel("Predicted average speed (km/h)")
    ax.set_title("Actual vs predicted (time-based test set)")
    ax.grid(alpha=0.25)
    fig.tight_layout()
    path = os.path.join(REPORTS_DIR, "actual_vs_predicted.png")
    fig.savefig(path, dpi=150)
    plt.close(fig)
    saved.append(os.path.basename(path))

    # 4. Residuals
    residuals = np.asarray(y_test) - np.asarray(predictions)
    fig, ax = plt.subplots(figsize=(8, 5))
    ax.hist(residuals, bins=40, color="#6366f1", alpha=0.8)
    ax.axvline(0, color="#ef4444", linestyle="--", linewidth=1.2)
    ax.set_xlabel("Residual (actual - predicted, km/h)")
    ax.set_ylabel("Count")
    ax.set_title("Residual distribution")
    ax.grid(axis="y", alpha=0.25)
    fig.tight_layout()
    path = os.path.join(REPORTS_DIR, "residuals.png")
    fig.savefig(path, dpi=150)
    plt.close(fig)
    saved.append(os.path.basename(path))

    # 5. Severity by area
    severity_frame = frame.copy()
    severity_frame["severity"] = (
        FREE_FLOW_SPEED_KMPH / severity_frame[TARGET]
    ).clip(lower=1.0, upper=3.0)
    by_area = (
        severity_frame.groupby("area")["severity"].mean().sort_values(ascending=False)
    )
    fig, ax = plt.subplots(figsize=(10, 5))
    ax.bar(by_area.index, by_area.values, color="#f59e0b")
    ax.set_ylabel("Average severity (50 / speed)")
    ax.set_title("Average traffic severity by area")
    ax.tick_params(axis="x", rotation=20)
    ax.grid(axis="y", alpha=0.25)
    fig.tight_layout()
    path = os.path.join(REPORTS_DIR, "severity_by_area.png")
    fig.savefig(path, dpi=150)
    plt.close(fig)
    saved.append(os.path.basename(path))

    # 6. Severity by weekday
    by_weekday = severity_frame.groupby("weekday")["severity"].mean().reindex(range(7))
    fig, ax = plt.subplots(figsize=(8, 5))
    ax.bar(WEEKDAY_LABELS, by_weekday.values, color="#8b5cf6")
    ax.set_ylabel("Average severity (50 / speed)")
    ax.set_title("Average traffic severity by weekday")
    ax.grid(axis="y", alpha=0.25)
    fig.tight_layout()
    path = os.path.join(REPORTS_DIR, "severity_by_weekday.png")
    fig.savefig(path, dpi=150)
    plt.close(fig)
    saved.append(os.path.basename(path))

    return saved


# ---------------------------------------------------------------------------
# 7. Train end to end
# ---------------------------------------------------------------------------
def train_model() -> dict:
    """Train, compare, tune, save artifacts, charts and metrics."""
    from ml.hourly_profile import build_and_save as build_hourly_profile

    Base.metadata.create_all(bind=engine)

    frame, used_files = load_dataset()
    train, test = time_split(frame)

    X_train = train[FEATURES].reset_index(drop=True)
    y_train = train[TARGET].reset_index(drop=True)
    X_test = test[FEATURES].reset_index(drop=True)
    y_test = test[TARGET].reset_index(drop=True)

    results: List[dict] = []
    fitted: Dict[str, Pipeline] = {}

    for name, estimator in baseline_models().items():
        print(f"[train] Training {name}...")
        pipeline = make_pipeline(estimator)
        cv_mae, cv_std = cross_validated_mae(pipeline, X_train, y_train)
        started = time.time()
        pipeline.fit(X_train, y_train)
        elapsed = round(time.time() - started, 1)
        metrics = evaluate(pipeline, X_test, y_test)
        fitted[name] = pipeline
        results.append(
            {
                "name": name,
                "cv_mae": round(cv_mae, 3),
                "cv_std": round(cv_std, 3),
                "test_mae": metrics["mae"],
                "rmse": metrics["rmse"],
                "r2": metrics["r2"],
                "tuned": False,
                "params": {},
                "fit_seconds": elapsed,
            }
        )
        print(
            f"  CV MAE {cv_mae:.3f} | Test MAE {metrics['mae']:.3f} | "
            f"RMSE {metrics['rmse']:.3f} | R2 {metrics['r2']:.4f}"
        )

    tree_results = [r for r in results if r["name"] in ("RandomForest", "GradientBoosting")]
    best_tree = min(tree_results, key=lambda row: row["cv_mae"])
    tuned_name = best_tree["name"]
    tuned_pipeline, tuning_info = tune_model(
        tuned_name, baseline_models()[tuned_name], X_train, y_train
    )
    tuned_metrics = evaluate(tuned_pipeline, X_test, y_test)
    results.append(
        {
            "name": f"Tuned {tuned_name}",
            "cv_mae": tuning_info["cv_mae"],
            "cv_std": 0.0,
            "test_mae": tuned_metrics["mae"],
            "rmse": tuned_metrics["rmse"],
            "r2": tuned_metrics["r2"],
            "tuned": True,
            "params": tuning_info["params"],
            "fit_seconds": tuning_info["tuning_seconds"],
        }
    )
    fitted[f"Tuned {tuned_name}"] = tuned_pipeline

    best_result = min(results, key=lambda row: row["cv_mae"])
    best_name = best_result["name"]
    best_pipeline = fitted[best_name]
    print(
        f"[train] Best model by CV MAE: {best_name} "
        f"(CV MAE {best_result['cv_mae']}, test MAE {best_result['test_mae']})"
    )

    importance = feature_importance(best_pipeline)
    charts = save_charts(results, best_pipeline, X_test, y_test, frame, importance)
    hourly_meta = build_hourly_profile()

    os.makedirs(MODELS_DIR, exist_ok=True)
    os.makedirs(REPORTS_DIR, exist_ok=True)
    joblib.dump(best_pipeline, MODEL_PATH)
    joblib.dump(best_pipeline.named_steps["preprocess"], PREPROCESSOR_PATH)
    with open(FEATURE_LIST_PATH, "w", encoding="utf-8") as handle:
        json.dump(
            {
                "categorical": CATEGORICAL_FEATURES,
                "numeric": NUMERIC_FEATURES,
                "all": FEATURES,
                "target": TARGET,
                "target_unit": "km/h",
            },
            handle,
            indent=2,
        )

    metadata = {
        "generated_at": datetime.utcnow().isoformat(timespec="seconds") + "Z",
        "dataset": {
            "source": "Kaggle — Bangalore City Traffic Dataset (preethamgouda)",
            "files": used_files,
            "rows": int(len(frame)),
            "date_range": [
                str(frame["date"].min().date()),
                str(frame["date"].max().date()),
            ],
            "areas": sorted(frame["area"].unique().tolist()),
            "roads": sorted(frame["road"].unique().tolist()),
            "target": "Average Speed",
            "target_unit": "km/h",
            "train_rows": int(len(train)),
            "test_rows": int(len(test)),
            "cutoff_date": TRAIN_CUTOFF_DATE,
            "train_date_range": [
                str(train["date"].min().date()),
                str(train["date"].max().date()),
            ],
            "test_date_range": [
                str(test["date"].min().date()),
                str(test["date"].max().date()),
            ],
        },
        "features": {
            "categorical": CATEGORICAL_FEATURES,
            "numeric": NUMERIC_FEATURES,
            "all": FEATURES,
            "target": TARGET,
            "excluded_to_avoid_leakage": [
                "Travel Time Index",
                "Congestion Level",
                "Traffic Volume",
                "Road Capacity Utilization",
                "Incident Reports",
                "Environmental Impact",
                "Public Transport Usage",
                "Traffic Signal Compliance",
                "Parking Usage",
                "Pedestrian and Cyclist Count",
            ],
        },
        "models": results,
        "best_model": best_result,
        "feature_importance": importance,
        "reference_speed_kmph": FREE_FLOW_SPEED_KMPH,
        "severity_formula": (
            "severity = clamp(reference_speed / predicted_speed, 1.0, 3.0); "
            "travel_minutes = (distance_km / reference_speed * 60) * severity "
            "* hourly_multiplier"
        ),
        "hourly_profile": hourly_meta,
        "data_sources": {
            "area_model": "real Kaggle data (daily, pre-trip features only)",
            "hourly_profile": hourly_meta["source"],
        },
        "charts": charts,
        "limitations": [
            "The Kaggle file is daily only; it has no hour-of-day column.",
            "Only strictly pre-trip features (area, road, weather, roadwork, weekday, month, is_weekend) are used to prevent leakage.",
            "R2 is modest (~0.04) because daily synthetic/aggregated Kaggle speeds have high day-to-day noise without hourly or live sensor inputs.",
            "Hourly shape comes from the hourly profile (traffic_real.csv -> user-logged commutes -> assumed curve).",
            "Areas outside the 8 Kaggle neighbourhoods fall back to the nearest covered area and are flagged 'estimated from nearby area'.",
        ],
    }

    with open(METADATA_PATH, "w", encoding="utf-8") as handle:
        json.dump(metadata, handle, indent=2)
    with open(os.path.join(REPORTS_DIR, "metrics.json"), "w", encoding="utf-8") as handle:
        json.dump(metadata, handle, indent=2)

    print("\n" + "=" * 78)
    print("CommuteBuddy pre-trip area model trained on Kaggle data (no leakage)")
    print(f"  rows          : {len(frame):,}")
    print(f"  train / test  : {len(train):,} / {len(test):,}")
    print(f"  target        : Average Speed (km/h)")
    print(f"  best model    : {best_name}")
    print(f"  test MAE      : {best_result['test_mae']} km/h")
    print(f"  test RMSE     : {best_result['rmse']} km/h")
    print(f"  test R2       : {best_result['r2']}")
    print(f"  hourly source : {hourly_meta['source']}")
    print("=" * 78)
    print("\nModel comparison (lower MAE is better):")
    print(f"{'model':28s} {'CV MAE':>8s} {'Test MAE':>9s} {'RMSE':>8s} {'R2':>8s}")
    for row in sorted(results, key=lambda r: r["test_mae"]):
        print(
            f"{row['name']:28s} {row['cv_mae']:8.3f} {row['test_mae']:9.3f} "
            f"{row['rmse']:8.3f} {row['r2']:8.4f}"
        )
    print()

    return metadata


def ensure_model() -> None:
    """Called at API startup: train if missing, and sync hourly profile."""
    from ml.hourly_profile import sync_if_real_csv_changed

    if not (os.path.exists(MODEL_PATH) and os.path.exists(METADATA_PATH)):
        print("[startup] No Kaggle model found — training now...")
        train_model()
    else:
        print(f"[startup] Model already present: {MODEL_PATH}")

    sync_if_real_csv_changed()


if __name__ == "__main__":
    train_model()
