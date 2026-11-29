import importlib
import os
import time
import pytest
from fastapi.testclient import TestClient
from app import main
from app.intents import classify, normalize

@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main,"DB_PATH",str(tmp_path/"test.db"))
    monkeypatch.setenv("ESCALATION_AFTER_SECONDS","1")
    main.init_db()
    with TestClient(main.app) as c:
        yield c

def voice(c, farmer, text):
    return c.post('/api/voice',json={'farmer_id':farmer,'text':text})

def release(c):
    a=voice(c,'suresh','माझं पाणी झालं, रमेशला पाणी सोडलं.')
    assert a.json()['action']=='confirm_release'
    b=voice(c,'suresh','हो')
    assert b.json()['action']=='released'
    return b.json()['handover_id']

def test_clean_database_seeds_fictional_schedule(client):
    data=client.get('/api/overview?farmer_id=suresh').json()
    assert [x['name'] for x in data['sequence']]==['Suresh Patil','Ramesh Jadhav','Mahesh Shinde']
    assert data['demo'] is True

def test_valid_handover_records_release_before_receipt(client):
    hid=release(client)
    h=client.get('/api/overview?farmer_id=suresh').json()['handovers'][0]
    assert h['id']==hid and h['status']=='awaiting_confirmation' and h['released_at'] and h['received_at'] is None

def test_negative_receipt_is_not_success_and_stores_flow_separately(client):
    hid=release(client)
    assert client.get('/api/overview?farmer_id=ramesh').json()['incoming']['id']==hid
    assert voice(client,'ramesh','नहीं, अभी तक पानी नहीं आया।').json()['action']=='confirm_receipt'
    result=voice(client,'ramesh','हाँ').json()
    assert result['action']=='not_received'
    handover=client.get('/api/overview?farmer_id=ramesh').json()['handovers'][0]
    assert handover['status']=='not_received' and handover['receipt_report']=='not_received' and handover['recipient_reported_at'] and handover['received_at'] is None
    flow=client.post('/api/handover/flow',json={'farmer_id':'suresh','handover_id':hid,'still_flowing':False})
    assert flow.json()['report']=='not flowing / stopped'

def test_invalid_recipient_out_of_sequence_and_ambiguous_do_not_mutate(client):
    result=voice(client,'suresh','I released water for Mahesh')
    assert result.json()['action']=='clarify'
    assert client.get('/api/overview?farmer_id=suresh').json()['handovers']==[]

def test_unauthorized_receipt_does_not_change_records(client):
    hid=release(client)
    result=voice(client,'mahesh','हाँ, पानी पहुँच गया है।')
    assert result.json()['action']=='clarify'
    handover=client.get('/api/overview?farmer_id=suresh').json()['handovers'][0]
    assert handover['id']==hid and handover['status']=='awaiting_confirmation'

def test_duplicate_handover_prevented_and_cancel_does_not_mutate(client):
    release(client)
    voice(client,'suresh','पाणी सोडलं रमेशसाठी')
    answer=voice(client,'suresh','नाही')
    assert answer.json()['action']=='cancelled'
    assert len(client.get('/api/overview?farmer_id=suresh').json()['handovers'])==1

def test_spoken_recipient_correction_uses_schedule_validation(client):
    with main.connect() as db:
        db.execute("INSERT INTO sessions(farmer_id,context,data,updated_at) VALUES('suresh','confirm_release','{\"to_farmer\":\"mahesh\",\"to_name\":\"Mahesh Shinde\"}',?)",(main.now(),))
    corrected=voice(client,'suresh','महेश नहीं, रमेश।')
    assert corrected.json()['action']=='confirm_release'
    assert voice(client,'suresh','हो').json()['action']=='released'
    handover=client.get('/api/overview?farmer_id=suresh').json()['handovers'][0]
    assert handover['to_farmer']=='ramesh'

def test_stale_confirmation_expires_without_mutation(client,monkeypatch):
    voice(client,'suresh','I released water for Ramesh')
    with main.connect() as db:
        db.execute("UPDATE sessions SET updated_at='2000-01-01T00:00:00+00:00' WHERE farmer_id='suresh'")
    monkeypatch.setenv('CONFIRMATION_TIMEOUT_SECONDS','1')
    result=voice(client,'suresh','हाँ')
    assert result.json()['action']=='clarify'
    assert client.get('/api/overview?farmer_id=suresh').json()['handovers']==[]

def test_multilingual_mixed_language_and_negation_intents():
    assert classify('माझी पाण्याची पाळी कधी आहे?')['intent']=='status'
    assert classify('Mera paani kab aayega?')['intent']=='status'
    assert classify('Majha paani complete zala')['intent']=='release'
    assert classify('Mera paani ho gaya, Ramesh ko paani chhod diya')['intent']=='release'
    assert classify('अबhi water nahi aaya')['intent']=='receipt_negative'
    assert classify('नाही, अजून पाणी आलं नाही')['intent']=='receipt_negative'

def test_ambiguous_and_empty_input_never_mutates(client):
    assert voice(client,'suresh','   ').json()['action'] is None
    assert voice(client,'suresh','help me please').json()['intent']=='unclear'
    assert client.get('/api/overview?farmer_id=suresh').json()['handovers']==[]

def test_timed_escalation_and_resolution_after_escalation(client):
    hid=release(client)
    voice(client,'ramesh','नहीं आया पानी')
    voice(client,'ramesh','हाँ')
    time.sleep(1.05)
    data=client.get('/api/overview?farmer_id=coordinator').json()
    assert data['handovers'][0]['status']=='escalated'
    assert data['escalations'][0]['status']=='open'
    assert voice(client,'ramesh','हाँ, पानी पहुँच गया है।').json()['action']=='confirm_receipt'
    assert voice(client,'ramesh','हाँ').json()['action']=='received'
    assert client.get('/api/overview?farmer_id=coordinator').json()['handovers'][0]['status']=='received'

def test_invalid_profile_rejected_and_reset(client):
    assert client.get('/api/overview?farmer_id=ghost').status_code==404
    release(client)
    assert client.post('/api/reset').json()['status']=='reset'
    assert client.get('/api/overview?farmer_id=suresh').json()['handovers']==[]

def test_api_health_and_demo_seed_idempotent(client):
    main.init_db()
    assert client.get('/api/health').json()['status']=='ok'
    assert len(client.get('/api/farmers').json())==4

def test_persistent_records_survive_new_api_client(client):
    release(client)
    with TestClient(main.app) as restarted:
        assert len(restarted.get('/api/overview?farmer_id=suresh').json()['handovers'])==1
