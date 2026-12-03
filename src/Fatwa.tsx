import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from './services/supabase'
import { bi } from './bilingual'
import { useLanguage } from './language'

type PublicAnswer = { id: string; answer_text: string; published_at: string }
type FatwaQuestion = { id: string; question_text: string; asker_name: string; asker_address: string; source: 'public' | 'students'; status: 'pending' | 'answered' | 'archived'; answer_text: string | null; created_at: string; answered_at: string | null }

export function FatwaQuestionForm({ source = 'public' }: { source?: 'public' | 'students' }) {
  const { language } = useLanguage()
  const [question, setQuestion] = useState('')
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [website, setWebsite] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const cleanQuestion = question.trim()
    const cleanName = name.trim()
    const cleanAddress = address.trim()
    if (cleanName.length < 2 || cleanAddress.length < 3) { setFailed(true); setMessage(bi('নাম ও ঠিকানা লিখুন।', 'Please enter your name and address.', language)); return }
    if (cleanQuestion.length < 10) { setFailed(true); setMessage(bi('প্রশ্নটি আরেকটু বিস্তারিত লিখুন (কমপক্ষে ১০ অক্ষর)।', 'Please add a little more detail (at least 10 characters).', language)); return }
    if (cleanQuestion.length > 4000) { setFailed(true); setMessage(bi('প্রশ্নটি ৪,০০০ অক্ষরের মধ্যে রাখুন।', 'Keep your question within 4,000 characters.', language)); return }
    if (website) { setQuestion(''); setWebsite(''); setFailed(false); setMessage(bi('প্রশ্নটি গ্রহণ করা হয়েছে। উপযুক্ত হলে উত্তর প্রকাশ করা হবে।', 'Your question was received. An answer will be published when available.', language)); return }
    if (!supabase) { setFailed(true); setMessage(bi('এই মুহূর্তে প্রশ্ন পাঠানো যাচ্ছে না। পরে আবার চেষ্টা করুন।', 'Questions cannot be sent right now. Please try again later.', language)); return }
    setSaving(true); setFailed(false); setMessage('')
    try {
      const { error } = await supabase.from('fatwa_questions').insert({ question_text: cleanQuestion, asker_name: cleanName, asker_address: cleanAddress, source })
      if (error) throw error
      setQuestion(''); setName(''); setAddress('')
      setMessage(bi('প্রশ্নটি গ্রহণ করা হয়েছে। উত্তর নির্বাচিত হলে পরিচয় ছাড়াই প্রকাশ করা হবে।', 'Your question was received. If answered, only the answer will be published.', language))
    } catch (error) {
      setFailed(true)
      const detail = error instanceof Error ? error.message : ''
      setMessage(bi(`প্রশ্ন পাঠানো যায়নি। ${detail ? `কারণ: ${detail}` : 'আবার চেষ্টা করুন।'}`, `Could not send the question. ${detail ? `Reason: ${detail}` : 'Please try again.'}`, language))
    } finally { setSaving(false) }
  }

  return <form className="fatwa-question-form" onSubmit={event => void submit(event)}>
    <label>{bi('আপনার নাম', 'Your name', language)}<input value={name} onChange={event => setName(event.target.value)} maxLength={120} required/></label>
    <label>{bi('আপনার ঠিকানা', 'Your address', language)}<input value={address} onChange={event => setAddress(event.target.value)} maxLength={300} required/></label>
    <label>{bi('আপনার মাসআলার প্রশ্ন', 'Your question', language)}<textarea rows={5} maxLength={4000} value={question} onChange={event => setQuestion(event.target.value)} placeholder={bi('প্রশ্নটি পরিষ্কারভাবে লিখুন…', 'Write your question clearly…', language)} required/></label>
    <span className="fatwa-form-note">{source === 'students' ? bi('নাম ও ঠিকানা শুধু অ্যাডমিন দেখবেন। উত্তর শুধু নিবন্ধিত, সক্রিয় শিক্ষার্থীদের প্যানেলে দেখা যাবে।', 'Only the administrator can see your name and address. The answer will be visible only in active registered students’ portals.', language) : bi('আপনার নাম ও ঠিকানা শুধু অ্যাডমিন দেখবেন। পাবলিক পাতায় পরিচয় ছাড়া শুধু প্রকাশিত উত্তর দেখানো হবে।', 'Only the administrator can see your name and address. Public pages show the published answer without your identity.', language)}</span>
    <label className="fatwa-honeypot" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={website} onChange={event => setWebsite(event.target.value)}/></label>
    <div className="fatwa-form-footer"><small>{question.length}/4,000</small><button className="primary-button" disabled={saving || question.trim().length < 10}>{saving ? bi('পাঠানো হচ্ছে…', 'Sending…', language) : bi('প্রশ্ন পাঠান', 'Send question', language)}</button></div>
    {message && <p className={`fatwa-feedback${failed ? ' is-error' : ''}`} role="status">{message}</p>}
  </form>
}

export function FatwaAnswers({ limit = 12, audience = 'public' }: { limit?: number; audience?: 'public' | 'students' }) {
  const { language } = useLanguage()
  const [answers, setAnswers] = useState<PublicAnswer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    async function load() {
      if (!supabase) { setLoading(false); setError(true); return }
      const answerQuery = supabase.from('fatwa_public_answers').select('id,answer_text,published_at').order('published_at', { ascending: false })
      if (audience === 'students') answerQuery.in('audience', ['public', 'students'])
      else answerQuery.eq('audience', 'public')
      const { data, error: loadError } = await answerQuery.limit(limit)
      if (!live) return
      setAnswers(data ?? []); setError(Boolean(loadError)); setLoading(false)
    }
    void load()
    return () => { live = false }
  }, [limit, audience])
  if (loading) return <div className="fatwa-empty">{bi('প্রকাশিত উত্তর লোড হচ্ছে…', 'Loading published answers…', language)}</div>
  if (error) return <div className="fatwa-empty">{bi('উত্তর এখন লোড করা যাচ্ছে না।', 'Answers are unavailable right now.', language)}</div>
  if (!answers.length) return <div className="fatwa-empty">{bi('এখনো কোনো উত্তর প্রকাশ করা হয়নি।', 'No answers have been published yet.', language)}</div>
  return <div className="fatwa-answer-list">{answers.map((answer, index) => <article className="fatwa-answer-card" key={answer.id}><span className="fatwa-answer-index">{new Intl.NumberFormat(language === 'bn' ? 'bn-BD' : 'en-US').format(index + 1)}</span><p>{answer.answer_text}</p><small>{new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(answer.published_at))}</small></article>)}</div>
}

export function AdminFatwaManager() {
  const [questions, setQuestions] = useState<FatwaQuestion[]>([])
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  const [deleting, setDeleting] = useState('')
  useEffect(() => {
    let live = true
    async function load() {
      if (!supabase) { setError('Supabase সংযোগ সেট করা নেই।'); setLoading(false); return }
      setLoading(true); setError('')
      const { data, error: loadError } = await supabase.from('fatwa_questions').select('*').order('created_at', { ascending: false }).limit(200)
      if (!live) return
      if (loadError) setError(`প্রশ্ন লোড হয়নি: ${loadError.message}`)
      const rows = (data ?? []) as FatwaQuestion[]
      setQuestions(rows)
      setDrafts(current => Object.fromEntries(rows.map(row => [row.id, current[row.id] ?? row.answer_text ?? ''])))
      setLoading(false)
    }
    void load()
    return () => { live = false }
  }, [reload])
  async function publish(question: FatwaQuestion) {
    const answer = (drafts[question.id] ?? '').trim()
    if (!answer) { setError('প্রকাশ করার আগে উত্তর লিখুন।'); return }
    if (!supabase) return
    setSaving(question.id); setError(''); setMessage('')
    const { error: saveError } = await supabase.rpc('publish_fatwa_answer', { p_question_id: question.id, p_answer_text: answer })
    setSaving('')
    if (saveError) { setError(`উত্তর প্রকাশ হয়নি: ${saveError.message}`); return }
    setMessage('উত্তর প্রকাশিত হয়েছে। পাবলিক সাইটে শুধু উত্তরটি দেখা যাবে।')
    setReload(value => value + 1)
  }
  async function remove(question: FatwaQuestion) {
    if (!supabase || deleting || !window.confirm(`${question.asker_name || 'প্রশ্নকারী'}-এর প্রশ্ন ও প্রকাশিত উত্তর মুছবেন?`)) return
    setDeleting(question.id); setError('')
    const { error: deleteError } = await supabase.rpc('delete_fatwa_question', { p_question_id: question.id })
    setDeleting('')
    if (deleteError) { setError(`প্রশ্ন মোছা যায়নি: ${deleteError.message}`); return }
    setMessage('প্রশ্ন ও প্রকাশিত উত্তর মুছে ফেলা হয়েছে।'); setReload(value => value + 1)
  }
  return <section className="premium-module fatwa-admin-module">
    <div className="premium-section-title"><div><div className="premium-date"><span/> একাডেমি পরিচালনা</div><h2>মাসআলা প্রশ্ন ও উত্তর</h2><p>উৎস অনুযায়ী উত্তর পাবলিক সাইটে অথবা শুধু নিবন্ধিত শিক্ষার্থীদের প্যানেলে প্রকাশিত হবে। প্রশ্নকারীর নাম ও ঠিকানা শুধু অ্যাডমিন দেখেন।</p></div><span className="live-pill"><i/> গোপনীয় প্রশ্ন</span></div>
    {(error || message) && <div className={error ? 'premium-alert' : 'fatwa-admin-success'} role="status">{error || message}</div>}
    {loading ? <article className="premium-panel"><div className="premium-empty"><p>প্রশ্ন লোড হচ্ছে…</p></div></article> : questions.length ? <div className="fatwa-admin-list">{questions.map(question => <article className="premium-panel fatwa-admin-card" key={question.id}>
      <div className="fatwa-admin-card-head"><span className={`fatwa-status ${question.source === 'students' ? 'answered' : ''}`}>{question.source === 'students' ? 'শিক্ষার্থী প্যানেল' : 'পাবলিক সাইট'} · {question.status === 'answered' ? 'উত্তর প্রকাশিত' : question.status === 'archived' ? 'আর্কাইভ' : 'নতুন প্রশ্ন'}</span><time>{new Intl.DateTimeFormat('bn-BD', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(question.created_at))}</time></div>
      <div className="fatwa-question-text">{question.question_text}</div><div className="fatwa-question-text"><b>প্রশ্নকারী:</b> {question.asker_name || 'পুরোনো প্রশ্ন'} · <b>ঠিকানা:</b> {question.asker_address || '—'}</div>
      <label className="fatwa-admin-answer">আপনার উত্তর<textarea rows={5} value={drafts[question.id] ?? ''} onChange={event => setDrafts(current => ({ ...current, [question.id]: event.target.value }))} placeholder="উত্তর লিখুন…"/></label>
      <div className="fatwa-admin-actions"><small>প্রকাশ করলে পাবলিক সাইটে শুধু উত্তরটি যাবে।</small><button type="button" className="fatwa-delete-action" disabled={Boolean(deleting)} onClick={() => void remove(question)} aria-label={`${question.asker_name || 'প্রশ্নকারী'}-এর মাসআলার প্রশ্ন ও প্রকাশিত উত্তর মুছুন`}>{deleting === question.id ? 'মুছছে…' : '🗑 মাসআলার প্রশ্ন ও প্রকাশিত উত্তর মুছুন'}</button><button className="premium-add" disabled={Boolean(saving) || !(drafts[question.id] ?? '').trim()} onClick={() => void publish(question)}>{saving === question.id ? 'প্রকাশ হচ্ছে…' : question.status === 'answered' ? 'উত্তর হালনাগাদ ও প্রকাশ' : 'উত্তর প্রকাশ করুন'}</button></div>
    </article>)}</div> : <article className="premium-panel"><div className="premium-empty"><span>✦</span><p>এখনো কোনো নতুন প্রশ্ন আসেনি।</p></div></article>}
  </section>
}
