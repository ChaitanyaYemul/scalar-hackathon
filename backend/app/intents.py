"""Small, deterministic multilingual intent and dialogue phrase matcher."""
import re
import unicodedata

YES = ("yes", "yeah", "haan", "han", "हाँ", "हां", "हो", "होय", "barobar", "होय", "correct", "right", "जी")
NO = ("no", "nahi", "nahin", "नहीं", "नाही", "गलत", "चुकीचं", "चुकलं")
ARRIVED = ("पहुंच", "पहुँच", "आ गया", "आया", "आलं", "आले", "आलंय", "आल", "reached", "arrived", "pohachla", "pohachलं")
RELEASE = ("छोड़", "छोड़ा", "सोड", "सोडलं", "सोडले", "released", "release", "chhod", "chhod diya", "paani ho gaya", "पाणी झालं", "पानी हो गया", "complete zala")
STATUS = ("कब", "kab", "कधी", "when", "status", "किसकी बारी", "मेरा turn", "mera turn", "paani kab", "turn kab", "माझी पाळी", "पानी कब", "पाणी कधी", "अगला", "next turn")
NOT_YET = ("अभी नहीं", "अभी तक नहीं", "नहीं आया", "नाही आलं", "अजून नाही", "नाही आले", "nahi aaya", "nahi aya", "abhi water nahi", "not yet", "hasn't", "नहीं पहुंचा", "नाही पोहोच")
CORRECTION = ("नहीं,", "नाही,", "नहीं ", "नाही ", "not ")

def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "").casefold()
    text = re.sub(r"[^\w\sाऀ-ॿ]", " ", text)
    return re.sub(r"\s+", " ", text).strip()

def has_any(text: str, terms) -> bool:
    return any(term.casefold() in text for term in terms)

def classify(text: str, context: str | None = None) -> dict:
    """Conservative phrase matching. Positive receipt is checked after negation."""
    value = normalize(text)
    if not value:
        return {"intent": "unclear", "confidence": 0.0}
    has_negation = has_any(value, ("नहीं", "नाही", "nahi", "nahin", "not", "hasn't"))
    mentions_delivery = has_any(value, ARRIVED) or any(word in value for word in ("पानी", "पाणी", "water", "paani", "pani"))
    negative_receipt = has_any(value, NOT_YET) or (has_negation and mentions_delivery)
    if negative_receipt:
        return {"intent": "receipt_negative", "confidence": 0.94}
    if context in ("confirm_release", "confirm_receipt", "confirm_negative", "confirm_flow"):
        if has_any(value, YES) and len(value.split()) <= 8:
            return {"intent": "yes", "confidence": 0.91}
        if has_any(value, NO):
            return {"intent": "no", "confidence": 0.88}
    if has_any(value, ARRIVED) and (has_any(value, YES) or "पाणी" in value or "पानी" in value or "water" in value):
        return {"intent": "receipt_positive", "confidence": 0.84}
    if has_any(value, RELEASE):
        return {"intent": "release", "confidence": 0.83}
    if has_any(value, STATUS):
        return {"intent": "status", "confidence": 0.86}
    if has_any(value, YES) and len(value.split()) <= 4:
        return {"intent": "yes", "confidence": 0.75}
    if has_any(value, NO):
        return {"intent": "no", "confidence": 0.75}
    return {"intent": "unclear", "confidence": 0.25}
