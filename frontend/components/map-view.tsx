"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Fragment } from "react";
import {
  Circle,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
} from "react-leaflet";

import { clusterColor } from "@/lib/format";
import type { College } from "@/lib/types";

export interface MapMarker {
  id: number;
  name: string;
  area: string;
  lat: number;
  lng: number;
  dropLat: number;
  dropLng: number;
  cluster: number;
  departure: string;
  score: number;
  routePoints?: [number, number][];
}

function pinIcon(label: string, color: string, size = 30) {
  return L.divIcon({
    className: "",
    html: `<div style="
      width:${size}px;height:${size}px;border-radius:9999px;
      background:${color};color:white;display:flex;align-items:center;
      justify-content:center;font-size:11px;font-weight:700;
      border:2px solid white;box-shadow:0 2px 6px rgba(0,0,0,.35);
      font-family:system-ui,sans-serif;">${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export default function MapView({
  college,
  home,
  homeRoute,
  markers,
}: {
  college: College;
  home: { name: string; lat: number; lng: number };
  homeRoute?: [number, number][];
  markers: MapMarker[];
}) {
  const center: [number, number] = [
    (college.lat + home.lat) / 2,
    (college.lng + home.lng) / 2,
  ];
  const userPositions: [number, number][] =
    homeRoute && homeRoute.length >= 2
      ? homeRoute
      : [
          [home.lat, home.lng],
          [college.lat, college.lng],
        ];
  const isRoadPath = Boolean(homeRoute && homeRoute.length > 2);

  return (
    <MapContainer
      center={center}
      zoom={11}
      scrollWheelZoom
      className="h-full w-full"
      style={{ minHeight: 480 }}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {/* User's home -> College road path */}
      <Polyline
        positions={userPositions}
        pathOptions={{
          color: "#2563eb",
          weight: 4,
          dashArray: isRoadPath ? undefined : "6 6",
          opacity: 0.85,
        }}
      />

      {/* College */}
      <Marker
        position={[college.lat, college.lng]}
        icon={pinIcon(college.short_name || "CAMPUS", "#0f766e", 40)}
      >
        <Popup>
          <strong>{college.name}</strong>
          <br />
          {college.area}, {college.city}
        </Popup>
      </Marker>

      {/* User's home */}
      <Marker position={[home.lat, home.lng]} icon={pinIcon("H", "#2563eb", 32)}>
        <Popup>
          <strong>Your pickup</strong>
          <br />
          {home.name}
        </Popup>
      </Marker>

      {/* Matched students + pickup-to-drop lines */}
      {markers.map((marker) => {
        const color = clusterColor(marker.cluster);
        return (
          <Fragment key={marker.id}>
            <Polyline
              positions={
                marker.routePoints && marker.routePoints.length >= 2
                  ? marker.routePoints
                  : [
                      [marker.lat, marker.lng],
                      [marker.dropLat, marker.dropLng],
                    ]
              }
              pathOptions={{ color, weight: 2.5, opacity: 0.55 }}
            />
            <Circle
              center={[marker.lat, marker.lng]}
              radius={650}
              pathOptions={{
                color,
                fillColor: color,
                fillOpacity: 0.08,
                weight: 1,
              }}
            />
            <Marker
              position={[marker.lat, marker.lng]}
              icon={pinIcon(marker.name[0] ?? "S", color, 28)}
            >
              <Popup>
                <strong>{marker.name}</strong>
                <br />
                {marker.area} · leaves {marker.departure}
                <br />
                Match score: {marker.score}% · cluster {marker.cluster}
              </Popup>
            </Marker>
          </Fragment>
        );
      })}
    </MapContainer>
  );
}
