"""
Bengaluru areas loader (reads single source of truth from backend/config/areas.json)
plus name/branch constants used by the demo seed script.
"""

from config import get_areas_config, get_college

AREAS = get_areas_config().get("areas", [])

BRANCHES = get_college().get("branches", ["CS", "IS", "EC", "AI", "EE", "ME", "CV", "DS"])

# Indian first / last names used to generate demo students.
FIRST_NAMES = [
    "Aarav", "Ananya", "Vivaan", "Diya", "Aditya", "Saanvi", "Arjun", "Aadhya",
    "Rohan", "Ishita", "Karthik", "Meera", "Nikhil", "Pooja", "Rahul", "Sneha",
    "Siddharth", "Kavya", "Varun", "Anjali", "Manish", "Divya", "Abhishek",
    "Nandini", "Harsha", "Shreya", "Pranav", "Aishwarya", "Tejas", "Ritika",
    "Sandeep", "Lakshmi", "Vikram", "Priya", "Akash", "Swati", "Deepak",
    "Neha", "Sanjay", "Tanvi", "Yash", "Bhavana", "Manoj", "Preethi",
    "Gaurav", "Raksha", "Suraj", "Anusha", "Kiran", "Vidya", "Ravi", "Sowmya",
    "Arun", "Deepika", "Pavan", "Chaitra", "Mohan", "Ramya", "Vishal", "Sahana",
]

LAST_NAMES = [
    "Sharma", "Rao", "Reddy", "Nair", "Iyer", "Gowda", "Shetty", "Kumar",
    "Patel", "Hegde", "Kulkarni", "Desai", "Menon", "Pillai", "Bhat",
    "Naidu", "Joshi", "Verma", "Gupta", "Mehta", "Srinivasan", "Kamath",
    "Acharya", "Prasad", "Mishra",
]
