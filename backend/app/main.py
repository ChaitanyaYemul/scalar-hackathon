"""PaaniBaari API: persistent demo data and server-authoritative handovers."""
from __future__ import annotations
import json
import os
import sqlite3
from contextlib import asynccontextmanager, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from .intents import classify

DB_PATH = os.getenv("DATABASE_PATH", "/data/paanibaari.db")
@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield

app = FastAPI(title="PaaniBaari", version="1.0.0", description="Voice-first irrigation handover demo API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")

@contextmanager
def connect():
    Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB_PATH, timeout=15)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

def init_db() -> None:
    with connect() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS farmers(id TEXT PRIMARY KEY, name TEXT NOT NULL, language TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'farmer');
        CREATE TABLE IF NOT EXISTS channels(id TEXT PRIMARY KEY, name TEXT NOT NULL, village TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE IF NOT EXISTS schedules(id INTEGER PRIMARY KEY, channel_id TEXT NOT NULL REFERENCES channels(id), farmer_id TEXT NOT NULL REFERENCES farmers(id), sequence INTEGER NOT NULL, slot TEXT NOT NULL, UNIQUE(channel_id, sequence));
        CREATE TABLE IF NOT EXISTS handovers(id TEXT PRIMARY KEY, channel_id TEXT NOT NULL REFERENCES channels(id), from_farmer TEXT NOT NULL REFERENCES farmers(id), to_farmer TEXT NOT NULL REFERENCES farmers(id), schedule_id INTEGER NOT NULL REFERENCES schedules(id), status TEXT NOT NULL, released_at TEXT, received_at TEXT, recipient_confirmed INTEGER NOT NULL DEFAULT 0, receipt_report TEXT, recipient_reported_at TEXT, flow_report TEXT, flow_reported_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY AUTOINCREMENT, farmer_id TEXT NOT NULL REFERENCES farmers(id), handover_id TEXT REFERENCES handovers(id), kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS sessions(farmer_id TEXT PRIMARY KEY REFERENCES farmers(id), context TEXT, data TEXT, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS escalations(id INTEGER PRIMARY KEY AUTOINCREMENT, handover_id TEXT NOT NULL REFERENCES handovers(id), status TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT);
        CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id TEXT, event TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL);
        """)
        handover_columns={row['name'] for row in db.execute("PRAGMA table_info(handovers)")}
        for name in ("receipt_report","recipient_reported_at"):
            if name not in handover_columns:
                db.execute(f"ALTER TABLE handovers ADD COLUMN {name} TEXT")
        count = db.execute("SELECT COUNT(*) n FROM farmers").fetchone()["n"]
        if count == 0:
            db.executemany("INSERT INTO farmers(id,name,language,role) VALUES(?,?,?,?)", [
                ("suresh", "Suresh Patil", "mr-IN", "farmer"), ("ramesh", "Ramesh Jadhav", "hi-IN", "farmer"),
                ("mahesh", "Mahesh Shinde", "mr-IN", "farmer"), ("coordinator", "Irrigation Coordinator", "hi-IN", "coordinator")])
            db.execute("INSERT INTO channels(id,name,village) VALUES('demo-channel','Shared Irrigation Channel','Demo Village, Maharashtra')")
            db.executemany("INSERT INTO schedules(channel_id,farmer_id,sequence,slot) VALUES('demo-channel',?,?,?)", [
                ("suresh",1,"06:00–08:00"),("ramesh",2,"08:00–10:00"),("mahesh",3,"10:00–12:00")])
            db.execute("INSERT INTO audit(actor_id,event,details,created_at) VALUES(NULL,'demo_seeded','Fictional demonstration scenario initialized',?)", (now(),))

class VoiceRequest(BaseModel):
    farmer_id: str
    text: str = Field(max_length=500)

class ActionRequest(BaseModel):
    farmer_id: str
    handover_id: str | None = None
    idempotency_key: str | None = None

class FlowRequest(ActionRequest):
    still_flowing: bool

def farmer(db, farmer_id: str):
    row = db.execute("SELECT * FROM farmers WHERE id=?", (farmer_id,)).fetchone()
    if not row: raise HTTPException(404, "Unknown demonstration profile")
    return row

def schedule_for(db, farmer_id: str):
    return db.execute("SELECT s.*, f.name, c.name channel_name FROM schedules s JOIN farmers f ON f.id=s.farmer_id JOIN channels c ON c.id=s.channel_id WHERE s.farmer_id=?", (farmer_id,)).fetchone()

def pending_incoming(db, farmer_id: str):
    return db.execute("SELECT h.*, a.name from_name, b.name to_name FROM handovers h JOIN farmers a ON a.id=h.from_farmer JOIN farmers b ON b.id=h.to_farmer WHERE h.to_farmer=? AND h.status IN ('awaiting_confirmation','not_received','escalated') ORDER BY h.created_at DESC LIMIT 1", (farmer_id,)).fetchone()

def record(db, actor, event, details):
    db.execute("INSERT INTO audit(actor_id,event,details,created_at) VALUES(?,?,?,?)", (actor,event,json.dumps(details,ensure_ascii=False),now()))

def model(row): return dict(row) if row else None

@app.get("/api/health")
def health(): return {"status":"ok","service":"paanibaari-api"}

@app.get("/api/farmers")
def farmers():
    with connect() as db: return [dict(x) for x in db.execute("SELECT id,name,language,role FROM farmers ORDER BY CASE role WHEN 'farmer' THEN 0 ELSE 1 END, id")]

@app.get("/api/schedules")
def schedules(channel_id: str = "demo-channel"):
    with connect() as db:
        if not db.execute("SELECT 1 FROM channels WHERE id=?",(channel_id,)).fetchone():
            raise HTTPException(404,"Unknown irrigation channel")
        return [dict(x) for x in db.execute("SELECT s.id,s.channel_id,s.sequence,s.slot,f.id farmer_id,f.name,f.language FROM schedules s JOIN farmers f ON f.id=s.farmer_id WHERE s.channel_id=? ORDER BY s.sequence",(channel_id,))]

@app.get("/api/notifications")
def notifications(farmer_id: str):
    with connect() as db:
        farmer(db,farmer_id)
        return [dict(x) for x in db.execute("SELECT * FROM notifications WHERE farmer_id=? ORDER BY id DESC",(farmer_id,))]

@app.get("/api/overview")
def overview(farmer_id: str = "suresh"):
    with connect() as db:
        current = farmer(db, farmer_id)
        # Accelerated demo escalation: unresolved reports progress after the
        # configured interval, using the saved release time (never a guessed cause).
        delay = max(1, int(os.getenv("ESCALATION_AFTER_SECONDS", "120")))
        overdue = db.execute("SELECT id,released_at FROM handovers WHERE status='not_received'").fetchall()
        for item in overdue:
            try:
                elapsed = datetime.now(timezone.utc).timestamp() - datetime.fromisoformat(item['released_at']).timestamp()
            except (TypeError, ValueError):
                elapsed = 0
            if elapsed >= delay:
                db.execute("UPDATE handovers SET status='escalated',updated_at=? WHERE id=?", (now(),item['id']))
                db.execute("INSERT INTO escalations(handover_id,status,created_at) SELECT ?,'open',? WHERE NOT EXISTS(SELECT 1 FROM escalations WHERE handover_id=? AND status='open')",(item['id'],now(),item['id']))
                record(db,None,"auto_escalated",{"handover_id":item['id'],"elapsed_seconds":int(elapsed)})
        order = [dict(x) for x in db.execute("SELECT s.sequence,s.slot,f.id farmer_id,f.name,f.language FROM schedules s JOIN farmers f ON f.id=s.farmer_id ORDER BY s.sequence")]
        handovers = [dict(x) for x in db.execute("SELECT h.*, a.name from_name,b.name to_name FROM handovers h JOIN farmers a ON a.id=h.from_farmer JOIN farmers b ON b.id=h.to_farmer ORDER BY h.created_at DESC LIMIT 12")]
        incoming = pending_incoming(db, farmer_id)
        notifications = [dict(x) for x in db.execute("SELECT * FROM notifications WHERE farmer_id=? ORDER BY id DESC LIMIT 6", (farmer_id,))]
        escalations = [dict(x) for x in db.execute("SELECT e.*,h.from_farmer,h.to_farmer,h.released_at,h.flow_report,h.status handover_status,a.name from_name,b.name to_name FROM escalations e JOIN handovers h ON h.id=e.handover_id JOIN farmers a ON a.id=h.from_farmer JOIN farmers b ON b.id=h.to_farmer ORDER BY e.created_at DESC")]
        current_turn = db.execute("SELECT s.*,f.name FROM schedules s JOIN farmers f ON f.id=s.farmer_id WHERE s.sequence=(SELECT MIN(sequence) FROM schedules WHERE farmer_id NOT IN (SELECT from_farmer FROM handovers WHERE status='received'))").fetchone()
        return {"farmer":dict(current),"schedule":model(schedule_for(db,farmer_id)),"sequence":order,"handovers":handovers,"incoming":model(incoming),"notifications":notifications,"escalations":escalations,"current_turn":model(current_turn),"demo":True}

@app.get("/api/history")
def history(farmer_id: str):
    with connect() as db:
        farmer(db,farmer_id)
        return [dict(x) for x in db.execute("SELECT h.*,a.name from_name,b.name to_name FROM handovers h JOIN farmers a ON a.id=h.from_farmer JOIN farmers b ON b.id=h.to_farmer WHERE from_farmer=? OR to_farmer=? ORDER BY created_at DESC", (farmer_id,farmer_id))]

@app.get("/api/escalations")
def get_escalations(farmer_id: str = "coordinator"):
    with connect() as db:
        person=farmer(db,farmer_id)
        if person['role']!="coordinator": raise HTTPException(403,"Coordinator profile required")
        return [dict(x) for x in db.execute("SELECT e.*,h.from_farmer,h.to_farmer,h.released_at,h.received_at,h.receipt_report,h.recipient_reported_at,h.flow_report,h.flow_reported_at,h.status handover_status,a.name from_name,b.name to_name FROM escalations e JOIN handovers h ON h.id=e.handover_id JOIN farmers a ON a.id=h.from_farmer JOIN farmers b ON b.id=h.to_farmer ORDER BY e.created_at DESC")]

def recipient_from_text(db, actor_id, text, default_next=True):
    names = db.execute("SELECT s.sequence,s.farmer_id,f.name FROM schedules s JOIN farmers f ON f.id=s.farmer_id WHERE s.channel_id='demo-channel' ORDER BY s.sequence").fetchall()
    normalized=text.casefold()
    aliases={"suresh":("सुरेश",),"ramesh":("रमेश",),"mahesh":("महेश",)}
    def mentioned(item):
        return [term for term in (item['name'].casefold(),item['farmer_id'],item['name'].split()[0].casefold(),*aliases.get(item['farmer_id'],())) if term in normalized]
    matches=[x for x in names if x['farmer_id'] != actor_id and mentioned(x)]
    if len(matches)==1: return matches[0]
    if len(matches)>1 and any(word in normalized for word in ("नहीं", "नाही", "nahi", "nahin", "not")):
        # In a correction, the last mentioned name is the proposed recipient;
        # the fixed schedule below still decides whether it is valid.
        return max(matches,key=lambda item:max(normalized.rfind(term) for term in mentioned(item)))
    if not matches and not default_next:
        return None
    own=schedule_for(db,actor_id)
    next_row=next((x for x in names if own and x['sequence']==own['sequence']+1),None)
    if not matches: return next_row
    return None

@app.post("/api/voice")
def voice(req: VoiceRequest):
    with connect() as db:
        person=farmer(db,req.farmer_id)
        old=db.execute("SELECT context,data,updated_at FROM sessions WHERE farmer_id=?",(req.farmer_id,)).fetchone()
        context=old['context'] if old else None
        if old:
            timeout=max(1,int(os.getenv("CONFIRMATION_TIMEOUT_SECONDS","90")))
            try:
                expired=(datetime.now(timezone.utc)-datetime.fromisoformat(old['updated_at'])).total_seconds()>timeout
            except (TypeError,ValueError):
                expired=True
            if expired:
                db.execute("DELETE FROM sessions WHERE farmer_id=?",(req.farmer_id,))
                old=None
                context=None
        intent=classify(req.text,context)
        result={"intent":intent["intent"],"confidence":intent["confidence"],"action":None,"message":"I didn’t understand that. Try asking about your turn, or say that you released water."}
        if old is None and intent['intent'] in ('yes','no'):
            result.update(action="clarify",message="That confirmation expired. Please repeat the update so I can read it back before recording it.")
        corrected_target = recipient_from_text(db,req.farmer_id,req.text,default_next=False) if context=="confirm_release" and intent["intent"]=="no" else None
        if corrected_target and old:
            prior_data=json.loads(old['data'] or "{}")
            own=schedule_for(db,req.farmer_id)
            if own and corrected_target['sequence']==own['sequence']+1:
                prior_data.update(to_farmer=corrected_target['farmer_id'],to_name=corrected_target['name'])
                db.execute("UPDATE sessions SET data=?,updated_at=? WHERE farmer_id=?",(json.dumps(prior_data),now(),req.farmer_id))
                result.update(action="confirm_release",message=f"Correction noted: {corrected_target['name']} is next in the recorded sequence. Did you release water for them?")
            else:
                db.execute("DELETE FROM sessions WHERE farmer_id=?",(req.farmer_id,))
                result.update(action="clarify",message=f"{corrected_target['name']} is not next in the recorded schedule. I did not change the recipient; please ask the coordinator.")
        elif intent["intent"]=="status":
            sched=schedule_for(db,req.farmer_id)
            prior=db.execute("SELECT h.*,f.name from_name FROM handovers h JOIN farmers f ON f.id=h.from_farmer WHERE h.to_farmer=? ORDER BY created_at DESC LIMIT 1",(req.farmer_id,)).fetchone()
            state=(f"Water released by {prior['from_name']}; receipt is not yet confirmed." if prior and prior['status']!='received' else f"Water was received from {prior['from_name']}." if prior else "No release report is recorded for your turn yet.")
            result.update(action="status",message=f"Your scheduled turn is {sched['slot'] if sched else 'not scheduled'}. {state}")
        elif intent["intent"]=="release":
            target=recipient_from_text(db,req.farmer_id,req.text)
            if not target:
                result.update(action="clarify",message="I heard more than one possible recipient. Please say the registered farmer’s name.")
            elif not schedule_for(db,req.farmer_id) or target['sequence'] != schedule_for(db,req.farmer_id)['sequence']+1:
                result.update(action="clarify",message=f"{target['name']} is not next in the recorded sequence. Please contact the coordinator.")
            else:
                data={"to_farmer":target['farmer_id'],"to_name":target['name']}
                db.execute("INSERT OR REPLACE INTO sessions(farmer_id,context,data,updated_at) VALUES(?,?,?,?)",(req.farmer_id,"confirm_release",json.dumps(data),now()))
                result.update(action="confirm_release",message=f"You said you released water for {target['name']}. Is that correct?")
        elif intent["intent"] in ("receipt_positive","receipt_negative"):
            incoming=pending_incoming(db,req.farmer_id)
            if not incoming:
                result.update(action="clarify",message="There is no pending handover for this profile.")
            else:
                outcome="received" if intent['intent']=="receipt_positive" else "not_received"
                data={"handover_id":incoming['id'],"outcome":outcome}
                db.execute("INSERT OR REPLACE INTO sessions(farmer_id,context,data,updated_at) VALUES(?,?,?,?)",(req.farmer_id,"confirm_receipt",json.dumps(data),now()))
                phrase="water reached your field" if outcome=="received" else "water has not reached your field yet"
                result.update(action="confirm_receipt",message=f"I understood that {phrase}. Is that correct?")
        elif intent["intent"] in ("yes","no") and context:
            data=json.loads(old['data'] or "{}")
            if intent["intent"]=="no":
                db.execute("DELETE FROM sessions WHERE farmer_id=?",(req.farmer_id,))
                result.update(action="cancelled",message="Okay, I have not changed the handover. Please tell me the correct update.")
            elif context=="confirm_release":
                existing=db.execute("SELECT id FROM handovers WHERE from_farmer=? AND to_farmer=? AND status!='received'",(req.farmer_id,data['to_farmer'])).fetchone()
                if existing:
                    result.update(action="duplicate",message="A handover for this recipient is already pending. I did not create another one.")
                else:
                    source=schedule_for(db,req.farmer_id); target=schedule_for(db,data['to_farmer'])
                    hid=f"h-{int(datetime.now(timezone.utc).timestamp()*1000)}-{req.farmer_id}"
                    db.execute("INSERT INTO handovers(id,channel_id,from_farmer,to_farmer,schedule_id,status,released_at,created_at,updated_at) VALUES(?,?,?,?,?,'awaiting_confirmation',?,?,?)",(hid,"demo-channel",req.farmer_id,data['to_farmer'],target['id'],now(),now(),now()))
                    db.execute("INSERT INTO notifications(farmer_id,handover_id,kind,message,created_at) VALUES(?,?,?,?,?)",(data['to_farmer'],hid,"incoming_call",f"{person['name']} reports releasing water for you",now()))
                    db.execute("INSERT INTO notifications(farmer_id,handover_id,kind,message,created_at) VALUES(?,?,?,?,?)",(req.farmer_id,hid,"release_recorded","Water release recorded; receipt is unconfirmed",now()))
                    record(db,req.farmer_id,"water_released",{"handover_id":hid,"to":data['to_farmer']})
                    result.update(action="released",message=f"Release reported at {now()}. Water released; receipt not confirmed yet.",handover_id=hid)
                db.execute("DELETE FROM sessions WHERE farmer_id=?",(req.farmer_id,))
            elif context=="confirm_receipt":
                h=db.execute("SELECT * FROM handovers WHERE id=? AND to_farmer=?",(data['handover_id'],req.farmer_id)).fetchone()
                if not h: raise HTTPException(409,"Handover is no longer pending")
                if data['outcome']=="received":
                    db.execute("UPDATE handovers SET status='received',recipient_confirmed=1,receipt_report='received',recipient_reported_at=?,received_at=?,updated_at=? WHERE id=?",(now(),now(),now(),h['id']))
                    db.execute("INSERT INTO notifications(farmer_id,handover_id,kind,message,created_at) VALUES(?,?,?,?,?)",(h['from_farmer'],h['id'],"receipt_confirmed","Recipient confirmed water receipt",now()))
                    db.execute("UPDATE escalations SET status='resolved',resolved_at=? WHERE handover_id=? AND status='open'",(now(),h['id']))
                    db.execute("INSERT OR REPLACE INTO sessions(farmer_id,context,data,updated_at) VALUES(?,?,?,?)",(h['from_farmer'],"confirm_flow",json.dumps({"handover_id":h['id']}),now()))
                    record(db,req.farmer_id,"receipt_confirmed",{"handover_id":h['id']})
                    result.update(action="received",message="Receipt confirmed and recorded. The releasing farmer has been notified.",handover_id=h['id'])
                else:
                    db.execute("UPDATE handovers SET status='not_received',recipient_confirmed=1,receipt_report='not_received',recipient_reported_at=?,updated_at=? WHERE id=?",(now(),now(),h['id']))
                    db.execute("INSERT INTO escalations(handover_id,status,created_at) SELECT ?,'open',? WHERE NOT EXISTS(SELECT 1 FROM escalations WHERE handover_id=? AND status='open')",(h['id'],now(),h['id']))
                    db.execute("INSERT OR REPLACE INTO sessions(farmer_id,context,data,updated_at) VALUES(?,?,?,?)",(h['from_farmer'],"confirm_flow",json.dumps({"handover_id":h['id']}),now()))
                    record(db,req.farmer_id,"receipt_not_received",{"handover_id":h['id']})
                    result.update(action="not_received",message="Not received is recorded. The releasing farmer has been asked whether water is still flowing. Coordinator follow-up remains available.",handover_id=h['id'])
                db.execute("DELETE FROM sessions WHERE farmer_id=?",(req.farmer_id,))
            elif context=="confirm_flow":
                h=db.execute("SELECT * FROM handovers WHERE id=?",(data.get('handover_id'),)).fetchone()
                db.execute("UPDATE handovers SET flow_report=?,flow_reported_at=?,updated_at=? WHERE id=?",("still flowing" if intent['intent']=="yes" else "not flowing / stopped",now(),now(),h['id']))
                db.execute("DELETE FROM sessions WHERE farmer_id=?",(req.farmer_id,))
                db.execute("INSERT INTO notifications(farmer_id,handover_id,kind,message,created_at) VALUES(?,?,?,?,?)",(h['to_farmer'],h['id'],"receipt_retry","Please confirm again whether water has reached your field",now()))
                record(db,req.farmer_id,"flow_reported",{"handover_id":h['id'],"report":"still flowing" if intent['intent']=="yes" else "not flowing / stopped"})
                result.update(action="flow_reported",message="Your separate flow report has been saved. The recipient has been asked to confirm receipt again.")
        elif intent["intent"]=="no" and not context:
            result.update(action="clarify",message="Okay. Tell me what needs correcting, or ask about your water turn.")
        # Spoken prompts follow the selected profile language for the common
        # handover actions; visible transcripts remain available for judges.
        action=result.get("action")
        if person['language']=="hi-IN":
            hindi={"status":"आपकी तय बारी सुबह 08:00 से 10:00 बजे है। पानी छोड़ने की सूचना नहीं मिली है।","confirm_release":"","released":"पानी छोड़ने की सूचना दर्ज हुई। पानी पहुँचना अभी पुष्टि नहीं हुआ है।","confirm_receipt":"मैंने समझा कि पानी पहुँचा है या अभी नहीं पहुँचा है। क्या यह सही है?","received":"पानी मिलने की पुष्टि दर्ज हुई। छोड़ने वाले किसान को सूचना भेजी गई।","not_received":"पानी अभी नहीं पहुँचा दर्ज किया गया है। छोड़ने वाले किसान से पानी के बहाव की अलग जानकारी माँगी गई है।","cancelled":"ठीक है। कोई बदलाव नहीं किया गया।","unclear":"मैं समझ नहीं पाया। अपनी बारी पूछें या पानी छोड़ने की सूचना बोलें।","flow_reported":"पानी के बहाव की जानकारी अलग से दर्ज की गई। प्राप्तकर्ता से फिर पुष्टि माँगी गई है।","duplicate":"इस किसान के लिए पानी छोड़ने की सूचना पहले से लंबित है।","clarify":"कृपया पंजीकृत किसान का नाम साफ़-साफ़ बताइए।"}
            if action in hindi: result['message']=hindi[action]
            if action=="confirm_release":
                prompt=db.execute("SELECT data FROM sessions WHERE farmer_id=?",(req.farmer_id,)).fetchone()
                if prompt: result['message']=f"क्या आपने {json.loads(prompt['data'])['to_name']} के लिए पानी छोड़ा है?"
            elif action=="confirm_receipt":
                receipt_data=json.loads(db.execute("SELECT data FROM sessions WHERE farmer_id=?",(req.farmer_id,)).fetchone()['data'])
                result['message']=("आपने कहा कि पानी आपके खेत तक पहुँच गया है। क्या यह सही है?" if receipt_data['outcome']=="received" else "आपने कहा कि पानी अभी तक आपके खेत तक नहीं पहुँचा है। क्या यह सही है?")
            elif action=="status":
                sched=schedule_for(db,req.farmer_id); prior=db.execute("SELECT h.status,f.name FROM handovers h JOIN farmers f ON f.id=h.from_farmer WHERE h.to_farmer=? ORDER BY h.created_at DESC LIMIT 1",(req.farmer_id,)).fetchone()
                state=(f"{prior['name']} ने पानी छोड़ा है; पहुँचने की पुष्टि बाकी है।" if prior and prior['status']!='received' else f"{prior['name']} से पानी मिलने की पुष्टि दर्ज है।" if prior else "अभी पानी छोड़ने की सूचना नहीं मिली है।")
                result['message']=f"आपकी तय बारी {sched['slot'] if sched else 'नहीं है'} है। {state}"
        elif person['language']=="mr-IN":
            marathi={"status":"तुमची ठरलेली पाळी सकाळी ६ ते ८ वाजेपर्यंत आहे. पाणी सोडल्याची नोंद अजून नाही.","confirm_release":"","released":"पाणी सोडल्याची नोंद झाली. पाणी पोहोचल्याची पुष्टी अजून झालेली नाही.","confirm_receipt":"पाणी पोहोचले किंवा अजून पोहोचले नाही असे मला समजले. हे बरोबर आहे का?","received":"पाणी मिळाल्याची पुष्टी नोंदवली. पाणी सोडणाऱ्या शेतकऱ्याला कळवले आहे.","not_received":"पाणी अजून पोहोचले नाही अशी नोंद झाली. पाण्याच्या प्रवाहाबद्दल वेगळी माहिती मागितली आहे.","cancelled":"ठीक आहे. कोणताही बदल केला नाही.","unclear":"मला समजले नाही. तुमची पाळी विचारा किंवा पाणी सोडल्याचे सांगा.","flow_reported":"प्रवाहाची माहिती वेगळी नोंदवली. पुन्हा पुष्टी मागितली आहे.","duplicate":"या शेतकऱ्यासाठी पाण्याची नोंद आधीच प्रलंबित आहे.","clarify":"नोंदणीकृत शेतकऱ्याचे नाव स्पष्ट सांगा."}
            if action in marathi: result['message']=marathi[action]
            if action=="confirm_release":
                prompt=db.execute("SELECT data FROM sessions WHERE farmer_id=?",(req.farmer_id,)).fetchone()
                if prompt: result['message']=f"तुम्ही {json.loads(prompt['data'])['to_name']} यांच्यासाठी पाणी सोडले आहे का?"
            elif action=="confirm_receipt":
                receipt_data=json.loads(db.execute("SELECT data FROM sessions WHERE farmer_id=?",(req.farmer_id,)).fetchone()['data'])
                result['message']=("तुम्ही सांगितले की पाणी तुमच्या शेतात पोहोचले. हे बरोबर आहे का?" if receipt_data['outcome']=="received" else "तुम्ही सांगितले की पाणी अजून तुमच्या शेतात पोहोचले नाही. हे बरोबर आहे का?")
            elif action=="status":
                sched=schedule_for(db,req.farmer_id); prior=db.execute("SELECT h.status,f.name FROM handovers h JOIN farmers f ON f.id=h.from_farmer WHERE h.to_farmer=? ORDER BY h.created_at DESC LIMIT 1",(req.farmer_id,)).fetchone()
                state=(f"{prior['name']} यांनी पाणी सोडले आहे; पोहोचल्याची पुष्टी बाकी आहे." if prior and prior['status']!='received' else f"{prior['name']} यांच्याकडून पाणी मिळाल्याची पुष्टी नोंदली आहे." if prior else "पाणी सोडल्याची नोंद अजून नाही.")
                result['message']=f"तुमची ठरलेली पाळी {sched['slot'] if sched else 'नोंदलेली नाही'} आहे. {state}"
        return result

@app.post("/api/handover/receipt")
def receipt(req: ActionRequest):
    return voice(VoiceRequest(farmer_id=req.farmer_id,text="हाँ, पानी पहुँच गया है।"))

@app.post("/api/handover/flow")
def flow(req: FlowRequest):
    with connect() as db:
        h=db.execute("SELECT * FROM handovers WHERE id=? AND from_farmer=? AND status IN ('not_received','escalated')",(req.handover_id,req.farmer_id)).fetchone()
        if not h: raise HTTPException(409,"No unresolved handover awaiting a flow report")
        report="still flowing" if req.still_flowing else "not flowing / stopped"
        db.execute("UPDATE handovers SET flow_report=?,flow_reported_at=?,updated_at=? WHERE id=?",(report,now(),now(),h['id']))
        db.execute("INSERT INTO notifications(farmer_id,handover_id,kind,message,created_at) VALUES(?,?,?,?,?)",(h['to_farmer'],h['id'],"receipt_retry","Please confirm again whether water reached your field",now()))
        record(db,req.farmer_id,"flow_reported",{"handover_id":h['id'],"report":report})
        return {"status":"saved","report":report,"message":"Flow report stored separately. A new receipt confirmation was requested."}

@app.post("/api/escalate")
def escalate(req: ActionRequest):
    with connect() as db:
        farmer(db,req.farmer_id)
        if req.farmer_id!="coordinator": raise HTTPException(403,"Coordinator profile required")
        h=db.execute("SELECT * FROM handovers WHERE id=? AND status='not_received'",(req.handover_id,)).fetchone()
        if not h: raise HTTPException(409,"Only unresolved delivery reports can be escalated")
        db.execute("UPDATE handovers SET status='escalated',updated_at=? WHERE id=?",(now(),h['id']))
        db.execute("INSERT OR IGNORE INTO escalations(handover_id,status,created_at) VALUES(?,'open',?)",(h['id'],now()))
        record(db,req.farmer_id,"escalated",{"handover_id":h['id']})
        return {"status":"escalated","handover_id":h['id']}

@app.post("/api/reset")
def reset():
    with connect() as db:
        for table in ("audit","escalations","notifications","sessions","handovers"):
            db.execute(f"DELETE FROM {table}")
        record(db,None,"demo_reset",{"message":"Fictional scenario restored"})
        return {"status":"reset"}
