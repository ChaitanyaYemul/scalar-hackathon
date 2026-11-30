import {useCallback,useEffect,useRef,useState} from 'react'
import {microphoneError, type Recognition} from './speech'
import {Mic, Droplets, Clock3, Bell, RotateCcw, Waves, Check, PhoneCall, CircleAlert, Volume2, Users, ChevronDown, Leaf, Radio} from 'lucide-react'

type Farmer={id:string,name:string,language:string,role:string}
type Overview={farmer:Farmer,schedule:{slot:string}|null,sequence:{sequence:number;slot:string;farmer_id:string;name:string}[],handovers:any[],incoming:any,notifications:any[],escalations:any[],current_turn:any,demo:boolean}

const api=async(path:string,options?:RequestInit)=>{const response=await fetch(`/api${path}`,{...options,headers:{'Content-Type':'application/json',...options?.headers}});if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(body.detail||`Request failed (${response.status})`)}return response.json()}
const people:Record<string,{mr:string,hi:string}>= {suresh:{mr:'मराठी',hi:'Marathi'},ramesh:{mr:'हिन्दी',hi:'Hindi'},mahesh:{mr:'मराठी',hi:'Marathi'},coordinator:{mr:'समन्वयक',hi:'Coordinator'}}
const languageName=(id:string)=>people[id]?.hi||'Demo profile'

export default function App(){
 const [farmers,setFarmers]=useState<Farmer[]>([]),[profile,setProfile]=useState('suresh'),[data,setData]=useState<Overview|null>(null)
 const [listening,setListening]=useState(false),[processing,setProcessing]=useState(false),[speaking,setSpeaking]=useState(false)
 const [transcript,setTranscript]=useState(''),[reply,setReply]=useState('Welcome. Ask about your water turn, or report that you released water.')
 const [error,setError]=useState(''),[toast,setToast]=useState(''),[testText,setTestText]=useState(''),[showTranscript,setShowTranscript]=useState(false)
 const [starting, setStarting] = useState(false)
 const [microphoneLanguage, setMicrophoneLanguage] = useState('')
 const [voiceNotice, setVoiceNotice] = useState('')
 const recognizer = useRef<Recognition | null>(null)
 const microphoneTimer = useRef<number | undefined>()
 const releaseMicrophone = useCallback(() => {
  window.clearTimeout(microphoneTimer.current)
  const active = recognizer.current
  recognizer.current = null
  if (active) {
   active.onaudiostart = null
   active.onresult = null
   active.onerror = null
   active.onend = null
   active.abort()
  }
 }, [])
 const stopListening = useCallback(() => {
  releaseMicrophone()
  setStarting(false)
  setListening(false)
 }, [releaseMicrophone])
 const refresh=useCallback(async()=>{try{const value=await api(`/overview?farmer_id=${profile}`);setData(value)}catch(e){setError((e as Error).message)}},[profile])
 useEffect(()=>{api('/farmers').then(setFarmers).catch(e=>setError(e.message))},[])
 useEffect(()=>{refresh();const id=window.setInterval(refresh,8000);return()=>clearInterval(id)},[refresh])
 useEffect(() => () => { releaseMicrophone(); window.speechSynthesis?.cancel() }, [releaseMicrophone])
 const speak=useCallback((text:string)=>{stopListening();setReply(text);setVoiceNotice('');if(!('speechSynthesis'in window)){setVoiceNotice('Spoken output is not supported in this browser. Text response is shown.');return}window.speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(text);utterance.lang=profile==='ramesh'?'hi-IN':profile==='coordinator'?'hi-IN':'mr-IN';const voices=window.speechSynthesis.getVoices();const voice=voices.find(v=>v.lang.toLowerCase().startsWith(utterance.lang.slice(0,2)));if(voice)utterance.voice=voice;else setVoiceNotice(`No ${utterance.lang} voice is installed. The spoken response may use a browser default.`);utterance.onstart=()=>setSpeaking(true);utterance.onend=()=>setSpeaking(false);utterance.onerror=()=>{setSpeaking(false);setVoiceNotice('Spoken output is unavailable. The response is shown below.')};window.speechSynthesis.speak(utterance)},[profile,stopListening])
 const sendUtterance=useCallback(async(text:string)=>{setProcessing(true);setError('');try{const result=await api('/voice',{method:'POST',body:JSON.stringify({farmer_id:profile,text})});speak(result.message);if(result.action==='released')setToast('Release recorded · receipt unconfirmed');if(result.action==='received')setToast('Receipt confirmed and recorded');if(result.action==='not_received')setToast('Not received · reconciliation opened');await refresh()}catch(e){setError(`Could not sync: ${(e as Error).message}`);speak('I could not save that update. Please check your connection and try again.')}finally{setProcessing(false)}},[profile,refresh,speak])
 const defaultLanguage = profile === 'ramesh' ? 'hi-IN' : 'mr-IN'
 const startListening = () => {
  if (recognizer.current || processing || speaking) return
  setError('')
  setVoiceNotice('')
  if (!window.isSecureContext) {
   setError('Microphone access requires HTTPS or localhost. Open http://localhost:3000 on the computer running PaaniBaari.')
   return
  }

  const Constructor = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!Constructor) {
   setError('This browser does not support speech recognition. Open this page in desktop Google Chrome and allow microphone access.')
   return
  }

  try {
   const recognition = new Constructor()
   recognition.lang = microphoneLanguage || defaultLanguage
   recognition.interimResults = true
   recognition.continuous = false
   recognizer.current = recognition
   setTranscript('')
   setStarting(true)
   recognition.onaudiostart = () => {
    window.clearTimeout(microphoneTimer.current)
    setStarting(false)
    setListening(true)
   }
   recognition.onresult = (event) => {
    let interim = ''
    let final = ''
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
     const result = event.results[i]
     if (result.isFinal) final += result[0].transcript + ' '
     else interim += result[0].transcript + ' '
    }
    setTranscript((final || interim).trim())
    if (!final.trim()) return
    stopListening()
    void sendUtterance(final.trim())
   }
   recognition.onerror = ({ error }) => {
    stopListening()
    setError(microphoneError(error))
   }
   recognition.onend = () => {
    recognizer.current = null
    stopListening()
    setError(microphoneError('no-speech'))
   }
   microphoneTimer.current = window.setTimeout(() => {
    stopListening()
    setError('The microphone did not start. Check for a permission prompt near the browser address bar, then try again.')
   }, 15000)
   recognition.start()
  } catch {
   stopListening()
   setError('The browser could not start speech recognition. Check microphone permissions and try again.')
  }
 }
 const reset=async()=>{stopListening();if(!window.confirm('Reset the fictional demo data and clear all handovers?'))return;try{await api('/reset',{method:'POST'});setToast('Demo scenario reset');await refresh()}catch(e){setError((e as Error).message)}}
 const statusLabel=(status:string)=>({awaiting_confirmation:'Released · receipt unconfirmed',received:'Received',not_received:'Not received',escalated:'Escalated'} as Record<string,string>)[status]||status
 const statusClass=(status:string)=>status==='received'?'good':status==='awaiting_confirmation'?'pending':'issue'
 const incoming=data?.incoming
 const unresolved=data?.handovers.find(h=>h.from_farmer===profile&&['not_received','escalated'].includes(h.status))
 const acceptCall=()=>{if(!incoming)return;speak(`${incoming.from_name} reports releasing water for your field. Has water reached your field?`);setToast('Simulated voice call · use microphone to reply')}
 return <main className="shell">
  <header className="topbar"><div className="brand"><div className="brand-icon"><Droplets size={23}/></div><div><strong>PaaniBaari</strong><small>Water handover, heard clearly</small></div></div><div className="header-actions"><span className="demo-label"><span/> DEMO DATA</span><button className="reset" onClick={reset} title="Reset demonstration"><RotateCcw size={16}/><span>Reset demo</span></button></div></header>
  <section className="profile-bar"><div className="profile-copy"><span>DEMO PROFILE</span><strong>Experience each side of the handover</strong></div><label className="profile-select"><Users size={17}/><select value={profile} disabled={processing} onChange={e=>{stopListening(); window.speechSynthesis?.cancel(); setSpeaking(false); setProfile(e.target.value); setMicrophoneLanguage(''); setError(''); setVoiceNotice(''); setTranscript('')}}>{farmers.map(f=><option key={f.id} value={f.id}>{f.name} · {languageName(f.id)}</option>)}</select><ChevronDown size={15}/></label></section>
  {error&&<div className="error-banner" role="alert"><CircleAlert size={18}/><span>{error}</span><button onClick={()=>setError('')} aria-label="Dismiss">×</button></div>}
  {toast&&<div className="toast" role="status">{toast}<button onClick={()=>setToast('')}>×</button></div>}
  <div className="layout">
   {profile==='coordinator'?<section className="coordinator main-panel"><div className="section-heading"><div><p className="eyebrow">CHANNEL OVERSIGHT · DEMO</p><h1>Coordinator view</h1><p className="muted">Reports from both farmers, with timestamps from saved records.</p></div><span className="channel-chip"><Waves size={15}/> Shared channel</span></div>
    <div className="stats"><div><span>Scheduled turns</span><b>{data?.sequence.length||0}</b></div><div><span>Recorded handovers</span><b>{data?.handovers.length||0}</b></div><div><span>Open issues</span><b>{data?.escalations.filter(x=>x.status==='open').length||0}</b></div></div>
    <h2 className="subhead">Irrigation sequence</h2><div className="sequence">{data?.sequence.map((s,i)=><div className="sequence-row" key={s.farmer_id}><span className="sequence-num">{String(i+1).padStart(2,'0')}</span><div><b>{s.name}</b><small>{s.slot} · {languageName(s.farmer_id)}</small></div><span className={data.current_turn?.farmer_id===s.farmer_id?'turn-chip current':'turn-chip'}>{data.current_turn?.farmer_id===s.farmer_id?'Current turn':'Scheduled'}</span></div>)}</div>
    <h2 className="subhead">Handover events</h2>{!data?.handovers.length?<div className="empty">No handovers recorded yet. Switch to Suresh to begin the demonstration.</div>:<div className="table-wrap"><table><thead><tr><th>From → to</th><th>Release time</th><th>Receipt time</th><th>Reports / state</th><th/></tr></thead><tbody>{data.handovers.map(h=><tr key={h.id}><td><b>{h.from_name}</b><span className="arrow"> → </span>{h.to_name}</td><td>{h.released_at?new Date(h.released_at).toLocaleString(): '—'}</td><td>{h.received_at?new Date(h.received_at).toLocaleString():'—'}</td><td><span className={`status ${statusClass(h.status)}`}>{statusLabel(h.status)}</span>{h.receipt_report&&<small className="detail">Recipient report: {h.receipt_report} · {h.recipient_reported_at?new Date(h.recipient_reported_at).toLocaleString():'time unavailable'}</small>}{h.status!=='received'&&h.released_at&&<small className="detail">Elapsed since release: {Math.max(0,Math.floor((Date.now()-new Date(h.released_at).getTime())/60000))} min</small>}{h.flow_report&&<small className="detail">Releasing farmer’s flow report: {h.flow_report} · {h.flow_reported_at?new Date(h.flow_reported_at).toLocaleString():'time unavailable'}</small>}</td><td>{h.status==='not_received'&&<button className="small-action" onClick={()=>api('/escalate',{method:'POST',body:JSON.stringify({farmer_id:'coordinator',handover_id:h.id})}).then(refresh).catch(e=>setError(e.message))}>Escalate</button>}</td></tr>)}</tbody></table></div>}
    {Boolean(data?.escalations?.length)&&<><h2 className="subhead">Coordinator follow-up</h2><div className="escalations">{data?.escalations?.map(e=><div key={e.id} className="escalation"><CircleAlert size={18}/><div><b>{e.from_name} → {e.to_name}</b><small>Released {e.released_at?new Date(e.released_at).toLocaleString():'time unavailable'} · {e.flow_report||'No flow report recorded'} · {e.status}</small></div></div>)}</div></>}
   </section>:<>
    <section className="main-panel farmer-panel"><div className="farmer-heading"><div><p className="eyebrow">{data?.farmer?.role==='farmer'?'YOUR IRRIGATION TURN':'DEMO PROFILE'}</p><h1>Namaste, {data?.farmer?.name?.split(' ')[0]||'farmer'}</h1><p className="muted">{data?.farmer?.language==='hi-IN'?'हिन्दी में बात करें':'मराठीत बोला'} <span className="dot-sep">·</span> {data?.schedule?.slot||'No scheduled turn'}</p></div><div className="avatar">{data?.farmer?.name?.split(' ').map(x=>x[0]).join('')||'PB'}</div></div>
     <div className="turn-card"><div className="turn-top"><span><Clock3 size={16}/> YOUR SCHEDULED TURN</span><span className="schedule-tag">{data?.schedule?.slot||'—'}</span></div><h2>{data?.schedule?.slot?'Today · '+data.schedule.slot:'Coordinator profile'}</h2><div className="current-state"><span className="state-icon"><Droplets size={18}/></span><div><b>Water status</b><p>{incoming?`Released by ${incoming.from_name} · awaiting your receipt confirmation`:unresolved?'Your next recipient has not confirmed receipt':data?.handovers.find(h=>h.to_farmer===profile)?.status==='received'?'Receipt confirmed for this handover':'No release report recorded for your turn yet'}</p></div></div><div className="handover-distinction"><span><i className="released-dot"/> Release report and receipt are stored separately.</span></div></div>
     {incoming&&<button className="incoming-call" onClick={acceptCall}><span className="call-icon"><PhoneCall size={20}/></span><span><b>Incoming voice call · simulated</b><small>{incoming.from_name} reported releasing water for your field</small></span><span className="call-action">Answer <ChevronDown size={17}/></span></button>}
     {unresolved&&<section className="resolve-card"><div className="resolve-title"><CircleAlert size={19}/><div><b>Receipt not confirmed downstream</b><small>{unresolved.from_name} recorded a release. No cause is assumed.</small></div></div><p>When ready, report whether water is still flowing toward {unresolved.to_name}.</p><div className="resolve-buttons"><button onClick={()=>speak(profile==='suresh'?'रमेश ने अभी पानी मिलने की पुष्टि नहीं की है। क्या पानी रमेश के खेत की ओर बह रहा है?':'Mahesh has not confirmed receipt yet. Is water still flowing toward the next field?')}><Volume2 size={15}/> Hear request</button><button onClick={()=>api('/handover/flow',{method:'POST',body:JSON.stringify({farmer_id:profile,handover_id:unresolved.id,still_flowing:true})}).then(r=>{setToast(r.message);refresh()}).catch(e=>setError(e.message))}><Waves size={16}/> Still flowing</button><button onClick={()=>api('/handover/flow',{method:'POST',body:JSON.stringify({farmer_id:profile,handover_id:unresolved.id,still_flowing:false})}).then(r=>{setToast(r.message);refresh()}).catch(e=>setError(e.message))}>Stopped / unsure</button></div></section>}
     <div className="voice-box"><div className="voice-status" role="status"><span className={listening?'live-dot':''}/>{starting?'Opening microphone…':listening?'Listening…':processing?'Processing your words…':speaking?'Speaking…':'READY WHEN YOU ARE'}</div><button className={`mic ${listening?'listening':''}`} onClick={starting||listening?stopListening:startListening} disabled={processing||speaking} aria-label={starting||listening?'Cancel listening':'Speak to PaaniBaari'}><Mic size={30}/><span>{starting||listening?'Cancel':'Tap to speak'}</span></button><label className="microphone-language">Microphone language
      <select value={microphoneLanguage || defaultLanguage} onChange={e=>setMicrophoneLanguage(e.target.value)} disabled={starting||listening||processing||speaking}>
       <option value="mr-IN">मराठी</option>
       <option value="hi-IN">हिन्दी</option>
       <option value="en-IN">English</option>
      </select>
     </label>
     {voiceNotice&&<p className="voice-hint" role="status">{voiceNotice}</p>}
     <p className="voice-hint">Ask about your turn, report a release, or confirm if water reached your field.</p><div className="speech-line"><span className="line-label">YOU SAID</span><p>{transcript||<em>Your live speech transcript appears here</em>}</p></div><div className="speech-line response"><span className="line-label"><Volume2 size={13}/> PAANIBAARI</span><p>{reply}</p></div>
      <button className="text-toggle" onClick={()=>setShowTranscript(!showTranscript)}>{showTranscript?'Hide':'Open'} transcript tester <span>· for debugging only</span></button>{showTranscript&&<form className="transcript-form" onSubmit={e=>{e.preventDefault();if(testText.trim()&&!starting&&!listening&&!processing&&!speaking){setTranscript(testText);void sendUtterance(testText);setTestText('')}}}><input value={testText} onChange={e=>setTestText(e.target.value)} placeholder="Example: Mera paani kab aayega?" aria-label="Transcript test text"/><button disabled={!testText.trim()||starting||listening||processing||speaking}>Test phrase</button></form>}
     </div>
     <p className="privacy-note"><Radio size={14}/> Voice recognition uses your browser and may send audio to its speech service. PaaniBaari sends the recognized text to its API and saves handover events.</p>
    </section>
    <aside className="side-panel"><section className="aside-card"><div className="aside-heading"><div><p className="eyebrow">SHARED CHANNEL</p><h2>Turn sequence</h2></div><Leaf size={19}/></div><div className="mini-sequence">{data?.sequence.map((s,i)=><div className={`mini-row ${s.farmer_id===profile?'selected':''}`} key={s.farmer_id}><span>{i+1}</span><div><b>{s.name}</b><small>{s.slot}</small></div>{s.farmer_id===profile&&<span className="you-badge">YOU</span>}</div>)}</div><div className="channel-location"><Waves size={15}/><span>Demo Village, Maharashtra</span></div></section>
     <section className="aside-card recent"><div className="aside-heading"><div><p className="eyebrow">SAVED RECORDS</p><h2>Recent handovers</h2></div><Bell size={18}/></div>{!data?.handovers.filter(h=>h.from_farmer===profile||h.to_farmer===profile).length?<p className="empty-small">No handovers recorded for this profile yet.</p>:data.handovers.filter(h=>h.from_farmer===profile||h.to_farmer===profile).slice(0,3).map(h=><div className="recent-item" key={h.id}><div className={`status-mark ${statusClass(h.status)}`}>{h.status==='received'?<Check size={14}/>:<Droplets size={14}/>}</div><div><b>{h.from_name} → {h.to_name}</b><small>{h.released_at?new Date(h.released_at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):'Time pending'}</small><span className={`status ${statusClass(h.status)}`}>{statusLabel(h.status)}</span></div></div>)}</section>
     <section className="sim-note"><PhoneCall size={16}/><p><b>Simulated telephone transport</b><br/>The incoming call is a demo notification. Your reply still uses the real microphone and spoken response.</p></section>
    </aside>
   </>}
  </div>
  <footer><span>PAANIBAARI · FICTIONAL DEMONSTRATION DATA</span><span>For prototype demonstration only · Not a live irrigation service</span></footer>
 </main>
}
