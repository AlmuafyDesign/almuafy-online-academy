import { useEffect, useState, type FormEvent } from 'react'
import { supabase, type AcademyProfile } from './services/supabase'
import { bi } from './bilingual'
import { useLanguage } from './language'

const BUCKET = 'student-work-submissions'
const MAX_FILE_SIZE = 10 * 1024 * 1024
const ACCEPTED_FILES = 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt'
type WorkFile = { path: string; name: string; type: string; size: number }
type WorkSubmission = { id: string; title: string; answer_text: string; answer_links: string[]; attachments: WorkFile[]; created_at: string; profiles?: any }

function displayDate(value: string, english: boolean) {
  return new Intl.DateTimeFormat(english ? 'en-GB' : 'bn-BD', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
}
function profileRecord(value: any) { return Array.isArray(value) ? value[0] : value }

export function StudentHomeworkInbox({ profile }: { profile: AcademyProfile }) {
  const { language } = useLanguage()
  const english = language === 'en'
  const [title, setTitle] = useState('')
  const [answer, setAnswer] = useState('')
  const [links, setLinks] = useState<string[]>([''])
  const [files, setFiles] = useState<File[]>([])
  const [rows, setRows] = useState<WorkSubmission[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let live = true
    async function load() {
      if (!supabase) { setError(bi('সংযোগ পাওয়া যায়নি।', 'Connection is unavailable.', language)); setLoading(false); return }
      setLoading(true); setError('')
      const { data, error: loadError } = await supabase.from('student_work_submissions').select('id,title,answer_text,answer_links,attachments,created_at').eq('student_id', profile.id).order('created_at', { ascending: false }).limit(100)
      if (!live) return
      setRows((data ?? []) as WorkSubmission[])
      if (loadError) setError(bi(`আগের জমাগুলো লোড হয়নি: ${loadError.message}`, `Previous submissions could not be loaded: ${loadError.message}`, language))
      setLoading(false)
    }
    void load()
    return () => { live = false }
  }, [profile.id, reload, language])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!supabase || saving) return
    const cleanLinks = links.map(item => item.trim()).filter(Boolean)
    const invalidLink = cleanLinks.find(item => { try { return !['http:', 'https:'].includes(new URL(item).protocol) } catch { return true } })
    if (invalidLink) { setError(bi('প্রতিটি লিংক http:// বা https:// দিয়ে শুরু হতে হবে।', 'Each link must start with http:// or https://.', language)); return }
    if (!title.trim() && !answer.trim() && !cleanLinks.length && !files.length) { setError(bi('লেখা, লিংক বা ফাইল—অন্তত একটি দিন।', 'Add at least one text answer, link, or file.', language)); return }
    const oversized = files.find(item => item.size > MAX_FILE_SIZE)
    if (oversized) { setError(bi('প্রতিটি ফাইল সর্বোচ্চ ১০ MB হতে পারবে।', 'Each file must be 10 MB or smaller.', language)); return }

    setSaving(true); setError(''); setMessage('')
    const submissionId = crypto.randomUUID()
    const uploaded: WorkFile[] = []
    try {
      for (const file of files) {
        const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, '_')
        const path = `${profile.id}/${submissionId}/${crypto.randomUUID()}-${safeName}`
        const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', cacheControl: '3600', upsert: false })
        if (uploadError) throw new Error(bi(`ফাইল আপলোড হয়নি: ${uploadError.message}`, `File upload failed: ${uploadError.message}`, language))
        uploaded.push({ path, name: file.name, type: file.type || 'application/octet-stream', size: file.size })
      }
      const { error: insertError } = await supabase.from('student_work_submissions').insert({
        id: submissionId,
        student_id: profile.id,
        title: title.trim(),
        answer_text: answer.trim(),
        answer_links: cleanLinks,
        attachments: uploaded,
      })
      if (insertError) throw new Error(bi(`জমা হয়নি: ${insertError.message}`, `Submission failed: ${insertError.message}`, language))
      setTitle(''); setAnswer(''); setLinks(['']); setFiles([])
      setMessage(bi('আপনার কাজ অ্যাডমিনের কাছে জমা হয়েছে।', 'Your work has been submitted to the administrator.', language))
      setReload(value => value + 1)
    } catch (cause) {
      if (uploaded.length) await supabase.storage.from(BUCKET).remove(uploaded.map(item => item.path))
      setError(cause instanceof Error ? cause.message : bi('জমা হয়নি। আবার চেষ্টা করুন।', 'Could not submit. Please try again.', language))
    } finally { setSaving(false) }
  }

  return <section className="student-card student-work-panel">
    <div className="student-work-heading"><div><span className="student-greeting">{bi('যেকোনো সময় জমা দিন', 'Submit any time', language)}</span><h2>{bi('আমার হোমওয়ার্ক জমা', 'My homework submissions', language)}</h2><p>{bi('অ্যাসাইনমেন্টের জন্য অপেক্ষা করতে হবে না। লেখা, ওয়েব লিংক, ছবি বা ডকুমেন্ট—যেকোনোভাবে পাঠাতে পারবেন।', 'You do not need to wait for an assignment. Send work as text, web links, images, or documents.', language)}</p></div><span className="student-work-mark" aria-hidden="true">↗</span></div>
    {message && <div className="student-feedback" role="status">{message}</div>}
    {error && <div className="student-error" role="status">{error}</div>}
    <form className="student-work-form" onSubmit={event => void submit(event)}>
      <label>{bi('কাজের শিরোনাম (ঐচ্ছিক)', 'Work title (optional)', language)}<input maxLength={200} value={title} onChange={event => setTitle(event.target.value)} placeholder={bi('যেমন: আজকের পড়া', 'For example: Today’s lesson', language)}/></label>
      <label>{bi('লিখে জমা দিন', 'Write your work', language)}<textarea rows={6} maxLength={12000} value={answer} onChange={event => setAnswer(event.target.value)} placeholder={bi('আপনার পড়া বা কাজের বিবরণ লিখুন…', 'Write about your lesson or work…', language)}/></label>
      <div className="homework-link-editor"><b>{bi('লিংক যোগ করুন', 'Add web links', language)}</b>{links.map((link, index) => <div className="homework-link-input" key={index}><input type="url" value={link} placeholder="https://…" onChange={event => setLinks(current => current.map((value, i) => i === index ? event.target.value : value))}/>{links.length > 1 && <button type="button" onClick={() => setLinks(current => current.filter((_, i) => i !== index))} aria-label={bi('লিংক সরান', 'Remove link', language)}>×</button>}</div>)}<button type="button" className="homework-secondary-button" onClick={() => setLinks(current => [...current, ''])}>＋ {bi('আরেকটি লিংক যোগ করুন', 'Add another link', language)}</button></div>
      <label className="homework-file-picker">{bi('ছবি বা ডকুমেন্ট যোগ করুন', 'Add images or documents', language)}<small>{bi('প্রতিটি ফাইল সর্বোচ্চ ১০ MB · PDF, Word, Excel, PowerPoint, TXT বা ছবি', 'Up to 10 MB each · PDF, Word, Excel, PowerPoint, TXT, or images', language)}</small><input type="file" accept={ACCEPTED_FILES} multiple onChange={event => { setFiles(current => [...current, ...Array.from(event.target.files ?? [])]); event.currentTarget.value = '' }}/></label>
      {!!files.length && <div className="homework-evidence"><b>{bi('নির্বাচিত ফাইল', 'Selected files', language)}</b>{files.map((file, index) => <span className="homework-selected-file" key={`${file.name}-${index}`}>{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB<button type="button" onClick={() => setFiles(current => current.filter((_, i) => i !== index))} aria-label={bi('ফাইল সরান', 'Remove file', language)}>×</button></span>)}</div>}
      <div className="student-work-submit-row"><small>{bi('সর্বোচ্চ ১২,০০০ অক্ষর', 'Up to 12,000 characters', language)}</small><button className="primary-button" disabled={saving}>{saving ? bi('জমা হচ্ছে…', 'Submitting…', language) : bi('হোমওয়ার্ক জমা দিন', 'Submit homework', language)}</button></div>
    </form>
    <div className="student-work-history"><div className="student-work-history-heading"><h3>{bi('আমার আগের জমা', 'My previous submissions', language)}</h3><span>{new Intl.NumberFormat(english ? 'en-US' : 'bn-BD').format(rows.length)}</span></div>
      {loading ? <div className="student-empty">{bi('জমাগুলো লোড হচ্ছে…', 'Loading submissions…', language)}</div> : rows.length ? rows.map(row => <WorkSubmissionCard row={row} key={row.id} language={language}/>) : <div className="student-empty">{bi('এখনো কোনো কাজ জমা দেননি।', 'You have not submitted any work yet.', language)}</div>}
    </div>
  </section>
}

function WorkSubmissionCard({ row, language }: { row: WorkSubmission; language: 'bn' | 'en' }) {
  const [files, setFiles] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const english = language === 'en'
  async function openFile(file: WorkFile) {
    if (!supabase) return
    const { data, error: linkError } = await supabase.storage.from(BUCKET).createSignedUrl(file.path, 300)
    if (linkError || !data?.signedUrl) { setError(bi('ফাইল খোলা যায়নি।', 'Could not open the file.', language)); return }
    setFiles(current => ({ ...current, [file.path]: data.signedUrl }))
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }
  return <article className="student-work-submission"><div className="student-work-submission-top"><b>{row.title || bi('জমা দেওয়া কাজ', 'Submitted work', language)}</b><time>{displayDate(row.created_at, english)}</time></div>{row.answer_text && <p className="student-work-answer">{row.answer_text}</p>}{row.answer_links?.map((link, index) => <a className="student-work-link" href={link} key={`${link}-${index}`} target="_blank" rel="noreferrer">{link} ↗</a>)}{!!row.attachments?.length && <div className="student-work-files">{row.attachments.map(file => <button type="button" key={file.path} onClick={() => void openFile(file)}>{files[file.path] && file.type.startsWith('image/') ? <img src={files[file.path]} alt={file.name}/> : null}{bi('ফাইল খুলুন', 'Open file', language)}: {file.name} ↗</button>)}</div>}{error && <small className="student-error">{error}</small>}</article>
}

type ProfileSummary = { full_name: string; email: string | null; phone: string | null; address: string | null }
type AdminWorkRow = WorkSubmission & { profiles?: ProfileSummary | ProfileSummary[] | null }
type LegacySubmission = { id: string; student_id: string; homework_id: string; answer_text: string | null; answer_url: string | null; answer_links?: string[]; attachments?: WorkFile[]; status: string; marks: number | null; teacher_feedback: string | null; submitted_at: string; profiles?: any; homework?: any }

export function AdminHomeworkInbox({ profile }: { profile: AcademyProfile }) {
  const [rows, setRows] = useState<AdminWorkRow[]>([])
  const [legacyRows, setLegacyRows] = useState<LegacySubmission[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let live = true
    async function load() {
      if (!supabase) { setError('Supabase সংযোগ সেট করা নেই।'); setLoading(false); return }
      setLoading(true); setError('')
      const [work, legacy] = await Promise.all([
        supabase.from('student_work_submissions').select('*,profiles(full_name,email,phone,address)').order('created_at', { ascending: false }).limit(500),
        supabase.from('homework_submissions').select('*,profiles(full_name,email,phone,address),homework(title)').order('submitted_at', { ascending: false }).limit(500),
      ])
      if (!live) return
      setRows((work.data ?? []) as AdminWorkRow[])
      setLegacyRows((legacy.data ?? []) as LegacySubmission[])
      const issue = work.error ?? legacy.error
      if (issue) setError(`জমা লোড হয়নি: ${issue.message}`)
      setLoading(false)
    }
    void load()
    return () => { live = false }
  }, [reload])

  async function remove(row: AdminWorkRow | LegacySubmission, legacy: boolean) {
    if (!supabase || busy) return
    const student = profileRecord(row.profiles)?.full_name || profileRecord(row.profiles)?.email || 'শিক্ষার্থী'
    const title = legacy ? profileRecord((row as LegacySubmission).homework)?.title || 'হোমওয়ার্ক জমা' : (row as AdminWorkRow).title || 'জমা দেওয়া কাজ'
    if (!window.confirm(`${student} শিক্ষার্থীর “${title}” জমা এবং সংযুক্ত ফাইল স্থায়ীভাবে মুছে ফেলবেন? এটি ফিরিয়ে আনা যাবে না।`)) return
    setBusy(row.id); setError(''); setMessage('')
    const submission = row as AdminWorkRow | LegacySubmission
    const attachments = Array.isArray(submission.attachments) ? submission.attachments.filter(file => file?.path) : []
    const bucket = legacy ? 'homework-submissions' : BUCKET
    if (attachments.length) {
      const { error: storageError } = await supabase.storage.from(bucket).remove(attachments.map(file => file.path))
      if (storageError) { setError(`ফাইল মুছে ফেলা যায়নি: ${storageError.message}`); setBusy(''); return }
    }
    const result = legacy
      ? await supabase.from('homework_submissions').delete().eq('id', row.id)
      : await supabase.from('student_work_submissions').delete().eq('id', row.id)
    setBusy('')
    if (result.error) { setError(`জমা মুছে ফেলা যায়নি: ${result.error.message}`); return }
    void supabase.from('activity_logs').insert({ actor_id: profile.id, action: 'শিক্ষার্থীর হোমওয়ার্ক জমা মুছে ফেলা', entity_type: legacy ? 'homework_submissions' : 'student_work_submissions', entity_id: row.id, details: { student } })
    setMessage('জমা ও সংযুক্ত ফাইল মুছে ফেলা হয়েছে।')
    setReload(value => value + 1)
  }

  return <section className="premium-module homework-inbox-module">
    <div className="premium-section-title"><div><div className="premium-date"><span/> শিক্ষার্থীদের কাজ</div><h2>হোমওয়ার্ক জমা</h2><p>শিক্ষার্থীরা যেকোনো সময় পাঠানো কাজ এখানে জমা দেয়। নাম, ঠিকানা ও সংযুক্তিসহ পর্যালোচনা করুন।</p></div><span className="live-pill"><i/> লাইভ জমা</span></div>
    {(error || message) && <div className={error ? 'premium-alert' : 'fatwa-admin-success'} role="status">{error || message}</div>}
    {loading ? <article className="premium-panel"><div className="premium-empty"><p>জমাগুলো লোড হচ্ছে…</p></div></article> : <>
      <div className="homework-inbox-summary"><article className="premium-stat mint"><small>স্বাধীন জমা</small><strong>{new Intl.NumberFormat('bn-BD').format(rows.length)}</strong></article><article className="premium-stat gold"><small>পুরোনো অ্যাসাইনমেন্ট জমা</small><strong>{new Intl.NumberFormat('bn-BD').format(legacyRows.length)}</strong></article></div>
      <div className="homework-inbox-list">{rows.map(row => <AdminWorkCard key={row.id} row={row} busy={busy === row.id} onDelete={() => void remove(row, false)}/>)}{legacyRows.map(row => <LegacyWorkCard key={`legacy-${row.id}`} row={row} busy={busy === row.id} onDelete={() => void remove(row, true)}/>)}{!rows.length && !legacyRows.length && <article className="premium-panel"><div className="premium-empty"><span>✦</span><p>এখনো কোনো শিক্ষার্থী হোমওয়ার্ক জমা দেয়নি।</p></div></article>}</div>
    </>}
  </section>
}

function AdminWorkCard({ row, busy, onDelete }: { row: AdminWorkRow; busy: boolean; onDelete: () => void }) {
  const person = profileRecord(row.profiles)
  return <article className="premium-panel homework-inbox-card"><div className="homework-inbox-card-head"><div><span className="fatwa-status">নতুন জমা</span><h3>{person?.full_name || 'নাম নেই'}{row.title && ` · ${row.title}`}</h3><small>{person?.email || ''}{person?.phone ? ` · ${person.phone}` : ''}{person?.address ? ` · ${person.address}` : ''}</small></div><time>{displayDate(row.created_at, false)}</time></div>{row.answer_text && <p className="student-work-answer">{row.answer_text}</p>}{row.answer_links?.map((link, index) => <a className="student-work-link" href={link} key={`${link}-${index}`} target="_blank" rel="noreferrer">{link} ↗</a>)}{!!row.attachments?.length && <div className="student-work-files">{row.attachments.map(file => <AdminWorkFile key={file.path} file={file} bucket={BUCKET}/>)}</div>}<div className="homework-inbox-card-foot"><small>{row.attachments?.length ?? 0}টি সংযুক্ত ফাইল</small><button className="manager-delete" disabled={busy} onClick={onDelete}>{busy ? 'মুছছে…' : 'জমা মুছুন'}</button></div></article>
}

function LegacyWorkCard({ row, busy, onDelete }: { row: LegacySubmission; busy: boolean; onDelete: () => void }) {
  const person = profileRecord(row.profiles)
  const homework = profileRecord(row.homework)
  const links = Array.isArray(row.answer_links) ? row.answer_links : row.answer_url ? [row.answer_url] : []
  return <article className="premium-panel homework-inbox-card"><div className="homework-inbox-card-head"><div><span className="fatwa-status answered">পুরোনো অ্যাসাইনমেন্ট</span><h3>{person?.full_name || 'নাম নেই'} · {homework?.title || 'হোমওয়ার্ক'}</h3><small>{person?.email || ''}{person?.phone ? ` · ${person.phone}` : ''}{person?.address ? ` · ${person.address}` : ''} · {row.status}</small></div><time>{displayDate(row.submitted_at, false)}</time></div>{row.answer_text && <p className="student-work-answer">{row.answer_text}</p>}{row.teacher_feedback && <p className="student-work-answer">শিক্ষকের মন্তব্য: {row.teacher_feedback}</p>}{links.map((link, index) => <a className="student-work-link" href={link} key={`${link}-${index}`} target="_blank" rel="noreferrer">{link} ↗</a>)}{!!row.attachments?.length && <div className="student-work-files">{row.attachments.map(file => <AdminWorkFile key={file.path} file={file} bucket="homework-submissions"/>)}</div>}<div className="homework-inbox-card-foot"><small>{row.marks != null ? `নম্বর: ${row.marks}` : 'পুরোনো জমা'}</small><button className="manager-delete" disabled={busy} onClick={onDelete}>{busy ? 'মুছছে…' : 'জমা মুছুন'}</button></div></article>
}

function AdminWorkFile({ file, bucket }: { file: WorkFile; bucket: string }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  async function open() {
    if (!supabase) return
    const { data, error: linkError } = await supabase.storage.from(bucket).createSignedUrl(file.path, 300)
    if (linkError || !data?.signedUrl) { setError('ফাইল খোলা যায়নি।'); return }
    setUrl(data.signedUrl)
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }
  return <span className="admin-work-file"><button type="button" onClick={() => void open()}>{file.type?.startsWith('image/') && url ? <img src={url} alt={file.name}/> : null}ফাইল খুলুন: {file.name} ↗</button>{error && <small>{error}</small>}</span>
}
