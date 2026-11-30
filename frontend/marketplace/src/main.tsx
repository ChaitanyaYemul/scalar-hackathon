import React, { FormEvent, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowUp, AudioLines, CalendarDays, Check, ChevronDown, CircleHelp, Clock3, CookingPot, Grid2X2, Headphones, Mic, Plus, Scissors, Search, Square, Store, Volume2, VolumeX, Wrench, X, Zap } from 'lucide-react'
import { api, Filters, Listing, Point, randomId, ServiceRequest } from './api'
import { listenBrowser, recordCloud, speak, SpeechFailure } from './speech'
import './style.css'

const categories = [
  { id: 'tailor', name: 'Tailor', icon: Scissors, color: 'rose', phrase: 'Find a tailor' },
  { id: 'cook', name: 'Cook', icon: CookingPot, color: 'amber', phrase: 'Find a cook' },
  { id: 'plumber', name: 'Plumber', icon: Wrench, color: 'blue', phrase: 'Find a plumber' },
  { id: 'electrician', name: 'Electrician', icon: Zap, color: 'lime', phrase: 'Find an electrician' },
  { id: 'cleaner', name: 'Cleaner', icon: Grid2X2, color: 'violet', phrase: 'Find a cleaner' },
]
type Directory = { categories: Record<string, string>; areas: string[]; demo: boolean; sampleProfiles: number }
type Reply = { filters: Filters; rows: Listing[]; message: string; understood: boolean; searched: boolean; general: boolean }
type Turn = { user: string; answer: string; general?: boolean }
type Pending = { listing: Listing; confirmation: string; job: string; name: string }
type Phase = 'ready' | 'opening' | 'listening' | 'recording' | 'thinking' | 'speaking'
const startingFilters: Filters = { category: '', area: '', location: null, available: false, budget: null, sort: 'nearby' }
const languageNames = { 'en-IN': 'English', 'hi-IN': 'हिन्दी', 'mr-IN': 'मराठी' }
const inr = new Intl.NumberFormat('en-IN', { currency: 'INR', style: 'currency', maximumFractionDigits: 0 })
const confirmWords = /^(?:yes|confirm|send it|haan|han|ho|हाँ|हां|हो)(?:\s+please)?[.!।]?$/i
const cancelWords = /^(?:no|cancel|nahi|नहीं|नाही)[.!।]?$/i
const requestWords = /\b(?:book|request|contact)\s+(?:the\s+)?(?:first|this|that|number\s+one)\b|पहला विकल्प|पहिला पर्याय/i

function Waymark({ size = 18 }: { size?: number }) {
  return <span className="waymark" style={{ width: size, height: size }} aria-hidden="true">
    <i /><i /><i /><i />
  </span>
}

function geo(): Promise<Point> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('Location sharing is unavailable. Enter your area instead.')); return }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
      () => reject(new Error('Could not get your location. Enter your area instead.')),
      { timeout: 9000, maximumAge: 60000 },
    )
  })
}

function ListingCard({ item, onRequest }: { item: Listing; onRequest: (item: Listing) => void }) {
  const service = categories.find(category => category.id === item.category)
  const Icon = service?.icon ?? Store
  return <article className="listing">
    <div className="listing-title">
      <div className={'category-icon ' + (service?.color ?? 'lime')}><Icon size={23} /></div>
      <div><h3>{item.name}</h3><div className="listing-meta"><Waymark size={13} /> {item.area}
        {item.distance !== null && <span>· {item.distance.toFixed(1)} km</span>}</div></div>
      {item.demo && <span className="badge">Sample</span>}
    </div>
    <p>{item.description}</p>
    <div className="listing-bottom"><div><strong>{inr.format(item.price)}</strong><small> starting price</small></div>
      <button className="small-button" disabled={!item.available} onClick={() => onRequest(item)}>
        {item.available ? 'Request service' : 'Unavailable'}</button></div>
  </article>
}

function Customer({ directory, cloudVoice, generalAI }: { directory: Directory; cloudVoice: boolean; generalAI: boolean }) {
  const [filters, setFilters] = useState(startingFilters)
  const [rows, setRows] = useState<Listing[]>([])
  const [turns, setTurns] = useState<Turn[]>([])
  const [searched, setSearched] = useState(false)
  const [message, setMessage] = useState('')
  const [interim, setInterim] = useState('')
  const [problem, setProblem] = useState('')
  const [phase, setPhase] = useState<Phase>('ready')
  const [language, setLanguage] = useState<keyof typeof languageNames>('en-IN')
  const [audioOn, setAudioOn] = useState(true)
  const [handsFree, setHandsFree] = useState(false)
  const [cloudOffer, setCloudOffer] = useState(false)
  const [view, setView] = useState<'find' | 'requests'>('find')
  const [requests, setRequests] = useState<ServiceRequest[]>([])
  const [pending, setPending] = useState<Pending | null>(null)
  const [showArea, setShowArea] = useState(false)
  const [areaDraft, setAreaDraft] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)
  const [allCategories, setAllCategories] = useState(false)
  const [samples, setSamples] = useState<Listing[] | null>(null)
  const [visibleSamples, setVisibleSamples] = useState(12)
  const [categorySearch, setCategorySearch] = useState('')
  const running = useRef(false)
  const controller = useRef<AbortController | null>(null)
  const stopRecording = useRef<AbortController | null>(null)
  const followupTimer = useRef<number | undefined>()
  const captureNext = useRef<() => void>(() => {})
  const canResume = useRef(false)
  const mounted = useRef(true)
  const newest = turns[turns.length - 1]

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      canResume.current = false
      window.clearTimeout(followupTimer.current)
      controller.current?.abort()
      window.speechSynthesis?.cancel()
    }
  }, [])

  function stopVoice() {
    canResume.current = false
    window.clearTimeout(followupTimer.current)
    controller.current?.abort()
    window.speechSynthesis?.cancel()
  }

  function makePending(item: Listing) {
    stopVoice()
    setPending({
      listing: item, confirmation: randomId(),
      name: localStorage.getItem('nearby-name') ?? '',
      job: '',
    })
  }

  async function reply(user: string, answer: string, vocal: boolean, continueConversation = true, general = false) {
    if (!mounted.current) return
    setTurns(previous => [...previous.slice(-11), { user, answer, general }])
    setInterim('')
    if (vocal && audioOn) {
      setPhase('speaking')
      const spoken = await speak(answer, language)
      if (!mounted.current) return
      if (!spoken && canResume.current) setProblem('Spoken playback was unavailable. The reply is shown on screen.')
      if (spoken && continueConversation && handsFree && canResume.current) {
        followupTimer.current = window.setTimeout(() => captureNext.current(), 350)
      }
    }
  }

  async function confirmRequest(draft: Pending) {
    if (draft.name.trim().length < 2 || draft.job.trim().length < 4) throw new Error('Add your name and a short description before sending.')
    const result = await api<{ demo?: boolean }>('/requests', 'POST', {
      provider_id: draft.listing.id, confirmation: draft.confirmation, name: draft.name.trim(), job: draft.job.trim(),
    })
    localStorage.setItem('nearby-name', draft.name.trim())
    setPending(null)
    return draft.listing.demo || result.demo
      ? 'Sample request saved in this demo. No real provider was contacted.'
      : 'Request sent. The provider can accept or decline it in their dashboard.'
  }

  async function process(text: string, vocal = false, starting = filters) {
    setPhase('thinking')
    setProblem('')
    if (pending && cancelWords.test(text.trim())) {
      setPending(null)
      await reply(text, 'Okay, I cancelled the draft.', vocal, false)
      return
    }
    if (pending && confirmWords.test(text.trim())) {
      if (pending.name.trim().length < 2 || pending.job.trim().length < 4) {
        await reply(text, 'Please add your name and job details in the request form first.', vocal, false)
      } else await reply(text, await confirmRequest(pending), vocal, false)
      return
    }
    if (pending && vocal) {
      const description = text.trim().slice(0, 400)
      setPending({ ...pending, job: description })
      await reply(text, pending.name.trim().length >= 2
        ? 'I heard: ' + description + '. Review the request, then say yes or press Confirm and send.'
        : 'I heard: ' + description + '. Add your name, then confirm to send.', true)
      return
    }
    if (rows.length && requestWords.test(text)) {
      makePending(rows[0])
      await reply(text, 'I opened a request for ' + rows[0].name + '. Add your name and describe the job, then confirm to send.', vocal, false)
      return
    }
    const history = turns.slice(-6).map(turn => ({ user: turn.user.slice(0,500), answer: turn.answer.slice(0,1200), general: turn.general ?? false }))
    const answer = await api<Reply>('/assistant', 'POST', { text, language, filters: starting, history })
    setFilters(answer.filters)
    if (answer.searched) { setRows(answer.rows); setSearched(true); setSamples(null) }
    else if (answer.understood) { setRows([]); setSearched(false) }
    await reply(text, answer.message, vocal, true, answer.general)
  }

  async function submit(text: string, starting = filters) {
    if (!text.trim() || running.current) return
    running.current = true
    canResume.current = false
    window.clearTimeout(followupTimer.current)
    setMessage('')
    try { await process(text.trim(), false, starting) }
    catch (error) { setProblem((error as Error).message) }
    finally { running.current = false; if (mounted.current) setPhase('ready') }
  }

  async function capture(useCloud = false) {
    if (running.current || !mounted.current) return
    const signal = new AbortController()
    const stop = new AbortController()
    controller.current = signal
    stopRecording.current = stop
    running.current = true
    canResume.current = true
    window.speechSynthesis?.resume()
    setInterim('')
    setProblem('')
    setCloudOffer(false)
    setPhase('opening')
    let partialText = ''
    try {
      const onAudio = () => setPhase(useCloud ? 'recording' : 'listening')
      const text = useCloud
        ? await recordCloud(onAudio, signal.signal, stop.signal)
        : await listenBrowser(language, onAudio, words => { partialText = words; setInterim(words) }, signal.signal)
      if (!signal.signal.aborted && text) await process(text, true)
      else if (!signal.signal.aborted) setProblem('No words came through. Try another speaking language, or type your request.')
    } catch (error) {
      if (!signal.signal.aborted && mounted.current) {
        setProblem((error as Error).message)
        if (partialText) setMessage(partialText)
        if (error instanceof SpeechFailure && cloudVoice && error.offerCloudRecording) setCloudOffer(true)
      }
    } finally {
      controller.current = null
      stopRecording.current = null
      running.current = false
      if (mounted.current) setPhase('ready')
    }
  }
  captureNext.current = () => { void capture() }

  async function chooseArea(area: string, point: Point | null = null) {
    const next = { ...filters, area, location: point }
    setFilters(next)
    setShowArea(false)
    if (filters.category && !running.current) {
      setPhase('thinking')
      try {
        const found = await api<Listing[]>('/search', 'POST', next)
        setRows(found)
        setSearched(true)
      } catch (error) { setProblem((error as Error).message) }
      finally { setPhase('ready') }
    }
  }

  async function refreshRequests() {
    try { setRequests(await api<ServiceRequest[]>('/requests')) }
    catch (error) { setProblem((error as Error).message) }
  }

  async function sendDraft(event: FormEvent) {
    event.preventDefault()
    if (!pending || running.current) return
    running.current = true
    setPhase('thinking')
    setProblem('')
    try {
      const answer = await confirmRequest(pending)
      await reply('Send my request', answer, false)
      setView('requests')
      await refreshRequests()
    } catch (error) { setProblem((error as Error).message) }
    finally { running.current = false; setPhase('ready') }
  }

  const micActive = ['opening', 'listening', 'recording'].includes(phase)
  const micLabel: Record<Phase, string> = { ready: 'Tap to speak', opening: 'Opening microphone…', listening: 'Listening…', recording: 'Recording · tap to send', thinking: 'Finding your answer…', speaking: 'Speaking · tap to stop' }

  return <>
    <div className="utility">
      <nav className="tabs" aria-label="Customer navigation">
        <button className={view === 'find' ? 'selected' : ''} onClick={() => setView('find')}><Search size={17} /> Find help</button>
        <button className={view === 'requests' ? 'selected' : ''} onClick={() => { stopVoice(); setView('requests'); void refreshRequests() }}><CalendarDays size={17} /> My requests</button>
      </nav>
      <button className="location" onClick={() => { setAreaDraft(filters.area); setShowArea(true); stopVoice() }}>
        <Waymark /> {filters.area || (filters.location ? 'My location' : 'Choose area')} <ChevronDown size={14} />
      </button>
    </div>
    {problem && <div role="alert" className="alert">{problem}<button aria-label="Dismiss" onClick={() => setProblem('')}><X size={17} /></button></div>}
    {view === 'find' ? <>
      <div className="find-grid">
        <section className="hero">
          <div className="voice-label"><AudioLines size={16} /> TALK TO NEARBY</div>
          <h1>Good help.<br className="headline-break" /> Close by.</h1>
          <p className="intro">{generalAI ? 'Find someone for the job, compare your options, or ask a question.' : 'Say what you need and where. I’ll look for people and shops nearby.'}</p>
          <div className="voice-panel">
            <button className={'mic ' + (micActive ? 'active' : '')} aria-label={phase === 'ready' ? 'Tap to speak' : micLabel[phase]}
              disabled={phase === 'thinking'} onClick={() => {
                if (phase === 'recording') stopRecording.current?.abort()
                else if (micActive || phase === 'speaking') stopVoice()
                else void capture()
              }}>{micActive || phase === 'speaking' ? <Square size={29} fill="currentColor" /> : <Mic size={34} strokeWidth={2.3} />}</button>
            <strong role="status">{micLabel[phase]}</strong>
            <div className="voice-controls">
              <label className="language"><span className="sr-only">Speaking language</span>
                <select aria-label="Speaking language" value={language} disabled={phase !== 'ready'}
                  onChange={event => setLanguage(event.target.value as keyof typeof languageNames)}>
                  {Object.entries(languageNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select><ChevronDown size={13} /></label>
              <button className="icon-button" aria-pressed={audioOn} aria-label={audioOn ? 'Mute spoken replies' : 'Play spoken replies'}
                onClick={() => { if (audioOn) stopVoice(); setAudioOn(!audioOn) }}>{audioOn ? <Volume2 size={17} /> : <VolumeX size={17} />}</button>
              <button className="icon-button" aria-pressed={handsFree} aria-label="Continue listening after a spoken reply"
                title="Continue listening after a spoken reply" onClick={() => { if (handsFree) { canResume.current = false; clearTimeout(followupTimer.current) }; setHandsFree(!handsFree) }}><Headphones size={17} /></button>
            </div>
            {cloudVoice && (cloudOffer || phase === 'ready') && <button className="text-button" onClick={() => void capture(true)} disabled={phase !== 'ready'}>Record with cloud transcription</button>}
          </div>
          {interim && <div className="live-transcript" role="status"><small>Heard</small><p>{interim}</p></div>}
          {newest && <div className="answer" aria-live="polite"><span className="answer-icon"><AudioLines size={17} /></span><div>
            <small>You: {newest.user}</small><p>{newest.answer}</p>
          </div>{phase === 'ready' && <button className="icon-button" aria-label="Replay answer" onClick={() => {
            setPhase('speaking'); void speak(newest.answer, language).then(() => setPhase('ready'))
          }}><Volume2 size={17} /></button>}</div>}
          <form className="composer" onSubmit={event => { event.preventDefault(); void submit(message) }}>
            <input aria-label="Describe the service you need" placeholder="Or type what you need…" value={message}
              maxLength={500} onChange={event => setMessage(event.target.value)} />
            <button aria-label="Send message" disabled={!message.trim() || phase !== 'ready'}><ArrowUp size={20} /></button>
          </form>
        </section>
        <section className="services">
          <div className="section-title"><h2>{samples ? 'Sample provider directory' : searched ? 'Matching services' : 'Explore services'}</h2>
            {samples && <button className="text-button" onClick={() => setSamples(null)}>Back to search</button>}</div>
          <p className="muted">{samples ? samples.length + ' fictional providers and shops' : searched ? [filters.area, filters.budget ? 'Under ' + inr.format(filters.budget) : '', filters.available ? 'Available' : ''].filter(Boolean).join(' · ') || 'Your search results' : 'Browse neighborhood businesses and independent professionals.'}</p>
          <div className="category-list">
            {categories.map(({ id, name, icon: Icon, color, phrase }) => <button key={id} className={'category ' + (filters.category === id ? 'chosen' : '')}
              disabled={phase !== 'ready'} onClick={() => void submit(phrase)}><span className={'category-icon ' + color}><Icon size={18} /></span>{name}</button>)}
          </div>
          <div className="directory-actions">
            <button className="text-button" onClick={() => setAllCategories(!allCategories)}><Grid2X2 size={15} />{allCategories ? 'Hide all services' : 'All services'}</button>
            {directory.sampleProfiles > 0 && !samples && <button className="text-button" onClick={async () => {
              try { setSamples(await api<Listing[]>('/demo-profiles')); setVisibleSamples(12) }
              catch (error) { setProblem((error as Error).message) }
            }}>Browse {directory.sampleProfiles} sample profiles</button>}
          </div>
          {allCategories && <div className="all-services">
            <input aria-label="Filter service categories" placeholder="Find a category…" value={categorySearch} onChange={e => setCategorySearch(e.target.value)} />
            <div className="row">{Object.entries(directory.categories).filter(([, name]) => name.toLowerCase().includes(categorySearch.toLowerCase())).map(([id, name]) =>
              <button key={id} className="small-button" disabled={phase !== 'ready'} onClick={() => void submit('Find ' + name,
                { ...filters, category: id, budget: null, available: false, sort: 'nearby' })}>{name}</button>)}</div>
          </div>}
          {samples && <><div className="listings">{samples.slice(0, visibleSamples).map(item => <ListingCard key={item.id} item={item} onRequest={makePending} />)}</div>
            {visibleSamples < samples.length && <button className="small-button more" onClick={() => setVisibleSamples(visibleSamples + 12)}>Show more profiles</button>}</>}
          {!samples && searched && rows.length > 0 && <div className="listings">{rows.map(item => <ListingCard key={item.id} item={item} onRequest={makePending} />)}</div>}
          {!samples && searched && !rows.length && <div className="empty"><Search size={26} /><h3>No matching listings</h3><p>Try a nearby area or remove a price or availability filter.</p><button className="small-button" onClick={() => void submit('clear filters')}>Clear filters</button></div>}
          {!samples && !searched && <div className="suggestion">
            <AudioLines size={21} /><div><h3>Try saying</h3><button className="example" disabled={phase !== 'ready'} onClick={() => void submit('Find a tailor in Kothrud')}>“Find a tailor in Kothrud”</button>
              <button className="example" disabled={phase !== 'ready'} onClick={() => void submit('I need a cook in Karve Nagar')}>“I need a cook in Karve Nagar”</button></div>
          </div>}
        </section>
      </div>
      {turns.length > 1 && <details className="history"><summary>Conversation history</summary>
        {turns.map((turn, index) => <div key={index}><strong>{turn.user}</strong><p>{turn.answer}</p></div>)}</details>}
      <div className="footer-note">{directory.demo ? 'Sample listings are fictional and do not contact real providers.' : 'Listings are submitted by service providers.'}
        <button className="text-button" onClick={() => setHelpOpen(!helpOpen)}><CircleHelp size={15} /> Voice help</button></div>
      {helpOpen && <p className="voice-help">Open this app on HTTPS or localhost. Browser speech may use your browser’s speech service. Cloud recording, when enabled, sends a short recording for transcription. You can type at any time.</p>}
    </> : <section className="requests-area"><h1>My requests</h1>
      {!requests.length && <div className="empty"><CalendarDays size={25} /><h3>No requests yet</h3><p>Choose a service and send a request to get started.</p></div>}
      <RequestList items={requests} mode="customer" update={async (id, status) => {
        try { await api('/requests/' + id, 'PATCH', { status }); await refreshRequests() } catch (failure) { setProblem((failure as Error).message) }
      }} />
    </section>}
    {showArea && <Dialog title="Where should I look?" close={() => setShowArea(false)}>
      <form className="dialog-form" onSubmit={event => { event.preventDefault(); if (areaDraft.trim()) void chooseArea(areaDraft.trim()) }}>
        <label>Neighborhood<input value={areaDraft} onChange={event => setAreaDraft(event.target.value)} placeholder="Enter your area" list="known-areas" /></label>
        <datalist id="known-areas">{directory.areas.map(area => <option key={area} value={area} />)}</datalist>
        <button className="primary" disabled={!areaDraft.trim()}>Search this area</button>
        <button className="small-button" type="button" onClick={async () => {
          try { await chooseArea('', await geo()) } catch (error) { setProblem((error as Error).message); setShowArea(false) }
        }}><Waymark /> Use my location</button>
      </form>
    </Dialog>}
    {pending && <Dialog title={'Request ' + pending.listing.name} close={() => { stopVoice(); setPending(null) }}>
      <form className="dialog-form" onSubmit={sendDraft}>
        <p>{pending.listing.demo ? 'This is a sample request.' : 'The provider will review your request and respond in the app.'}</p>
        <label>Your name<input value={pending.name} onChange={event => setPending({ ...pending, name: event.target.value })} maxLength={70} required /></label>
        <label>What do you need?<textarea value={pending.job} onChange={event => setPending({ ...pending, job: event.target.value })} minLength={4} maxLength={400} required placeholder="Describe the job and when you need help" /></label>
        <button type="button" className="small-button" disabled={phase === 'thinking'} onClick={() => {
          if (phase === 'recording') stopRecording.current?.abort()
          else if (micActive || phase === 'speaking') stopVoice()
          else void capture()
        }}><Mic size={17} />{phase === 'ready' ? 'Speak your request or confirmation' : micLabel[phase]}</button>
        {(interim || newest?.answer) && <p aria-live="polite" className="muted">{interim || newest.answer}</p>}
        {!!problem && <p role="alert" className="error">{problem}</p>}
        <button className="primary" disabled={phase !== 'ready' || pending.job.trim().length < 4 || pending.name.trim().length < 2}>Confirm and send request</button>
      </form>
    </Dialog>}
  </>
}

function Dialog({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); close() }}>
    <div className="dialog-head"><h2>{title}</h2><button className="icon-button" aria-label="Close" onClick={close}><X size={20} /></button></div>
    {children}
  </dialog>
}

function RequestList({ items, mode, update }: { items: ServiceRequest[]; mode: 'provider' | 'customer'; update: (id: string, status: string) => Promise<void> }) {
  return <div className="listings">{items.map(item => <article className="listing" key={item.id}>
    <div className="listing-title"><h3>{mode === 'provider' ? item.customer_name : item.provider_name}</h3><span className="badge">{item.status}</span></div>
    {item.demo && <small>Sample request</small>}<p>{item.job}</p>
    <div className="listing-meta"><Clock3 size={15} />{new Date(item.created).toLocaleString('en-IN')}</div>
    {item.status === 'requested' && <div className="row">
      {mode === 'provider' ? <>
        <button className="small-button" onClick={() => void update(item.id, 'accepted')}><Check size={16} /> Accept</button>
        <button className="small-button" onClick={() => void update(item.id, 'declined')}>Decline</button>
      </> : <button className="small-button" onClick={() => void update(item.id, 'cancelled')}>Cancel request</button>}
    </div>}
  </article>)}</div>
}

const emptyDraft = { name: '', category: 'tailor', area: '', price: '', description: '', available: true }

function Provider({ directory }: { directory: Directory }) {
  const [items, setItems] = useState<Listing[]>([])
  const [requests, setRequests] = useState<ServiceRequest[]>([])
  const [draft, setDraft] = useState(emptyDraft)
  const [editing, setEditing] = useState('')
  const [location, setLocation] = useState<Point | null>(null)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function load() {
    try {
      const [listings, orders] = await Promise.all([api<Listing[]>('/listings/mine'), api<ServiceRequest[]>('/requests?mode=provider')])
      setItems(listings); setRequests(orders)
    } catch (failure) { setError((failure as Error).message) }
  }
  useEffect(() => { void load() }, [])
  async function save(event: FormEvent) {
    event.preventDefault()
    setError(''); setBusy(true)
    try {
      await api('/listings' + (editing ? '/' + editing : ''), editing ? 'PUT' : 'POST', { ...draft, price: Number(draft.price), location })
      setOpen(false); await load()
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  function edit(item?: Listing) {
    setLocation(null)
    setEditing(item?.id ?? '')
    setDraft(item ? { ...item, price: String(item.price), available: Boolean(item.available) } : emptyDraft)
    setOpen(true); setError('')
  }
  return <section className="provider-area">
    <div className="provider-top"><div><h1>Provider dashboard</h1><p className="muted">Publish a service and manage the requests people send you.</p></div>
      <button className="primary" onClick={() => edit()}><Plus size={18} /> Add service</button></div>
    {error && <p className="alert" role="alert">{error}</p>}
    <div className="provider-grid"><section><h2>Your listings</h2>
      {!items.length && <div className="empty"><Store size={24} /><h3>No services yet</h3><p>Add your service, area and starting price.</p></div>}
      <div className="listings">{items.map(item => <article className="listing" key={item.id}><h3>{item.name}</h3>
        <p>{directory.categories[item.category]} · {item.area} · {inr.format(item.price)}</p>
        <button className="small-button" onClick={() => edit(item)}>Edit listing</button>
      </article>)}</div></section>
      <section><div className="section-title"><h2>Incoming requests</h2><button className="text-button" onClick={() => void load()}>Refresh</button></div>
      {!requests.length && <div className="empty"><CalendarDays size={24} /><h3>No incoming requests</h3><p>Requests appear here when customers contact your listing.</p></div>}
      <RequestList items={requests} mode="provider" update={async (id, status) => {
        try { await api('/requests/' + id, 'PATCH', { status }); await load() }
        catch (failure) { setError((failure as Error).message) }
      }} /></section></div>
    {open && <Dialog title={editing ? 'Edit service' : 'Add a service'} close={() => setOpen(false)}>
      <form className="dialog-form" onSubmit={save}>
        <label>Service or business name<input required minLength={2} maxLength={70} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <label>Service category<select value={draft.category} onChange={event => setDraft({ ...draft, category: event.target.value })}>
          {Object.entries(directory.categories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Neighborhood<input required minLength={2} maxLength={80} value={draft.area} onChange={event => setDraft({ ...draft, area: event.target.value })} /></label>
        <button type="button" className="small-button" onClick={async () => {
          try { setLocation(await geo()) } catch (failure) { setError((failure as Error).message) }
        }}><Waymark size={16} />{location ? 'Location added' : 'Add location for nearby searches'}</button>
        <label>Starting price in ₹<input type="number" min="1" max="100000" required value={draft.price} onChange={event => setDraft({ ...draft, price: event.target.value })} /></label>
        <label>Services offered<textarea required minLength={10} maxLength={400} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={draft.available} onChange={event => setDraft({ ...draft, available: event.target.checked })} /> Accepting requests</label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save listing'}</button>
      </form>
    </Dialog>}
  </section>
}

function App() {
  const [role, setRole] = useState<'customer' | 'provider'>('customer')
  const [directory, setDirectory] = useState<Directory>({ areas: [], categories: {}, demo: false, sampleProfiles: 0 })
  const [healthError, setHealthError] = useState('')
  const [cloudVoice, setCloudVoice] = useState(false)
  const [generalAI, setGeneralAI] = useState(false)
  useEffect(() => {
    Promise.all([api<Directory>('/directory'), api<{ cloudVoice: boolean; generalAI: boolean }>('/health')])
      .then(([data, health]) => { setDirectory(data); setCloudVoice(health.cloudVoice); setGeneralAI(health.generalAI) })
      .catch((error: Error) => setHealthError(error.message))
  }, [])
  return <main className="shell">
    <header className="header">
      <div className="brand"><div className="brand-icon"><Waymark size={25} /></div><strong>Nearby<span>Help</span></strong></div>
      <button className="switch" onClick={() => setRole(role === 'customer' ? 'provider' : 'customer')}>
        {role === 'customer' ? <Store size={18} /> : <Search size={18} />}{role === 'customer' ? 'Offer a service' : 'Find services'}
      </button>
    </header>
    {healthError && <p className="alert" role="alert">{healthError}</p>}
    {role === 'customer' ? <Customer directory={directory} cloudVoice={cloudVoice} generalAI={generalAI} /> : <Provider directory={directory} />}
  </main>
}

createRoot(document.getElementById('root')!).render(<App />)
