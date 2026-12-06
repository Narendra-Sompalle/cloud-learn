import { useMemo, useState, type FormEvent } from 'react'
import { ArrowRight, Award, Building2, Check, ExternalLink, List, Map as MapIcon, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { api, type ApiRecord } from './api'
import './admin-certification-roadmaps.css'

type Step = { name: string; exam: string; note: string; url: string; optional: boolean; required: boolean }
type Draft = { id: string; provider_id: string; new_provider_name: string; area: string; role: string; title: string; summary: string; steps: Step[] }
const blankStep = (): Step => ({ name: '', exam: '', note: '', url: '', optional: false, required: false })
const blankDraft = (): Draft => ({ id: '', provider_id: '', new_provider_name: '', area: '', role: '', title: '', summary: '', steps: [blankStep()] })
const idOf = (item: ApiRecord) => String(item.id ?? '')
const nameOf = (item: ApiRecord) => String(item.name ?? item.title ?? idOf(item))

export default function AdminCertificationRoadmaps({ providers, journeys, onChanged }: { providers: ApiRecord[]; journeys: ApiRecord[]; onChanged: () => void }) {
  const [draft, setDraft] = useState<Draft>(blankDraft)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [search, setSearch] = useState('')
  const [activeTab, setActiveTab] = useState<'add' | 'existing'>('add')
  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(current => ({ ...current, [key]: value }))
  const edit = (journey: ApiRecord) => {
    setDraft({
      id: idOf(journey), provider_id: String(journey.provider_id ?? ''), new_provider_name: '', area: String(journey.area ?? ''),
      role: String(journey.role ?? ''), title: String(journey.title ?? ''), summary: String(journey.summary ?? ''),
      steps: Array.isArray(journey.steps) && journey.steps.length ? journey.steps.map((step: ApiRecord) => ({
        name: String(step.name ?? step.credential_name ?? ''), exam: String(step.exam_code ?? step.exam ?? step.code ?? ''),
        note: String(step.note ?? ''), url: String(step.url ?? ''), optional: Boolean(step.optional ?? step.is_optional), required: Boolean(step.required ?? step.is_required),
      })) : [blankStep()],
    })
    setActiveTab('add')
    setError(''); setSuccess('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const save = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setSuccess('')
    try {
      const providerId = draft.provider_id === '__new_provider__'
        ? String((await api.createProvider(draft.new_provider_name.trim())).id ?? '')
        : draft.provider_id
      if (!providerId) throw new Error('Choose or add a certification provider or organization.')
      const body = { provider_id: providerId, area: draft.area, role: draft.role, title: draft.title, summary: draft.summary, steps: draft.steps }
      if (draft.id) await api.updateJourney(draft.id, body)
      else await api.createJourney(body)
      setSuccess(draft.id ? 'Certification roadmap updated and visible to learners.' : 'Certification roadmap added and visible to learners.')
      setDraft(blankDraft()); setActiveTab('existing'); onChanged()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save the certification roadmap.') }
    finally { setBusy(false) }
  }
  const remove = async (journey: ApiRecord) => {
    if (!window.confirm(`Remove the public roadmap “${nameOf(journey)}”?`)) return
    setBusy(true); setError(''); setSuccess('')
    try {
      await api.deleteJourney(idOf(journey))
      setSuccess('Certification roadmap removed from the public catalog.')
      if (draft.id === idOf(journey)) setDraft(blankDraft())
      onChanged()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not remove the roadmap.') }
    finally { setBusy(false) }
  }
  const providerNames = useMemo(() => new Map(providers.map(provider => [idOf(provider), nameOf(provider)])), [providers])
  const visibleJourneys = useMemo(() => journeys.filter(journey => `${nameOf(journey)} ${journey.area ?? ''} ${journey.role ?? ''} ${providerNames.get(String(journey.provider_id ?? '')) ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())), [journeys, providerNames, search])
  return <>
    <header className="admin-roadmaps-header"><div className="admin-roadmaps-heading-icon"><MapIcon size={22}/></div><div><span>PUBLIC CERTIFICATION CATALOG</span><h1>Certification roadmaps</h1><p>Create step-by-step certification guides for any provider or field. Published roadmaps appear on the public Certifications page.</p></div><div className="admin-roadmaps-total"><b>{journeys.length}</b><span>published<br/>roadmaps</span></div></header>
    {error && <div className="admin-alert error" role="alert">{error}</div>}{success && <div className="admin-alert success" role="status">{success}</div>}
    <nav className="admin-roadmaps-tabs" aria-label="Certification roadmap sections" role="tablist">
      <button type="button" role="tab" aria-selected={activeTab === 'add'} className={activeTab === 'add' ? 'active' : ''} onClick={() => setActiveTab('add')}><Plus size={17}/><span>{draft.id ? 'Edit roadmap' : 'Add roadmap'}</span></button>
      <button type="button" role="tab" aria-selected={activeTab === 'existing'} className={activeTab === 'existing' ? 'active' : ''} onClick={() => setActiveTab('existing')}><List size={17}/><span>Existing roadmaps</span><i>{journeys.length}</i></button>
    </nav>
    <div className={`admin-roadmaps-layout${activeTab === 'add' ? '' : ' is-hidden'}`}>
      <section className="admin-roadmap-editor">
        <div className="admin-roadmap-editor-heading"><div><span className="admin-roadmap-kicker">{draft.id ? 'UPDATE PUBLIC GUIDE' : 'NEW PUBLIC GUIDE'}</span><h2>{draft.id ? 'Edit roadmap' : 'Build a roadmap'}</h2><p>Start with the organization and pathway, then add each certification milestone.</p></div>{draft.id && <button type="button" className="admin-roadmap-cancel-icon" aria-label="Cancel editing" onClick={() => { setDraft(blankDraft()); setError(''); setSuccess('') }}><X size={18}/></button>}</div>
        <form className="admin-roadmap-form" onSubmit={save}>
          <section className="admin-roadmap-form-section"><div className="admin-roadmap-section-label"><span>01</span><div><b>Pathway details</b><small>Choose how learners will find this roadmap.</small></div></div><div className="admin-roadmap-fields">
            <label className="admin-roadmap-field admin-roadmap-wide">Certification organization<select required value={draft.provider_id} onChange={event => update('provider_id', event.target.value)}><option value="">Select an organization</option>{providers.map((provider, index) => <option key={idOf(provider) || index} value={idOf(provider)}>{nameOf(provider)}</option>)}<option value="__new_provider__">＋ Add a new organization</option></select><small>Works with any vendor or certification body.</small></label>
            {draft.provider_id === '__new_provider__' && <label className="admin-roadmap-field admin-roadmap-wide">Organization name<input required maxLength={200} placeholder="Cisco, Python Institute, Oracle…" value={draft.new_provider_name} onChange={event => update('new_provider_name', event.target.value)}/></label>}
            <label className="admin-roadmap-field">Topic or discipline<input required maxLength={200} placeholder="Networking, programming, data…" value={draft.area} onChange={event => update('area', event.target.value)}/><small>Shown as a category tag.</small></label>
            <label className="admin-roadmap-field">Target role<input required maxLength={200} placeholder="Network engineer, Python developer…" value={draft.role} onChange={event => update('role', event.target.value)}/><small>Who this pathway is designed for.</small></label>
            <label className="admin-roadmap-field admin-roadmap-wide">Roadmap title<input required maxLength={250} placeholder="Become a network security specialist" value={draft.title} onChange={event => update('title', event.target.value)}/></label>
            <label className="admin-roadmap-field admin-roadmap-wide">Short introduction<textarea required maxLength={2000} rows={3} placeholder="Describe what learners will be able to do after completing this pathway." value={draft.summary} onChange={event => update('summary', event.target.value)}/></label>
          </div></section>
          <section className="admin-roadmap-form-section"><div className="admin-roadmap-section-label"><span>02</span><div><b>Certification milestones</b><small>Put milestones in the order learners should follow.</small></div></div><div className="admin-roadmap-steps">{draft.steps.map((step, index) => <fieldset className="admin-roadmap-step-card" key={index}>
            <legend className="sr-only">Milestone {index + 1}</legend><div className="admin-roadmap-step-head"><span className="admin-roadmap-step-number">{String(index + 1).padStart(2, '0')}</span><div><b>Milestone {index + 1}</b><small>{step.optional ? 'Optional · learners can skip this step' : 'Required part of this roadmap'}</small></div>{draft.steps.length > 1 && <button type="button" className="admin-roadmap-remove-step" aria-label={`Remove milestone ${index + 1}`} onClick={() => update('steps', draft.steps.filter((_, i) => i !== index))}><Trash2 size={16}/></button>}</div>
            <div className="admin-roadmap-fields"><label className="admin-roadmap-field">Certification name<input required maxLength={250} placeholder="Cisco Certified Network Associate" value={step.name} onChange={event => update('steps', draft.steps.map((item, i) => i === index ? { ...item, name: event.target.value } : item))}/></label><label className="admin-roadmap-field">Certification code<input required maxLength={120} placeholder="CCNA · 200-301" value={step.exam} onChange={event => update('steps', draft.steps.map((item, i) => i === index ? { ...item, exam: event.target.value } : item))}/></label>
              <label className="admin-roadmap-field admin-roadmap-wide">Guidance or prerequisites <span className="admin-roadmap-optional-hint">Optional</span><textarea maxLength={2000} rows={2} placeholder="Add useful prerequisites or preparation advice." value={step.note} onChange={event => update('steps', draft.steps.map((item, i) => i === index ? { ...item, note: event.target.value } : item))}/></label><label className="admin-roadmap-field admin-roadmap-wide">Official certification page <span className="admin-roadmap-optional-hint">Optional</span><input type="url" placeholder="https://…" value={step.url} onChange={event => update('steps', draft.steps.map((item, i) => i === index ? { ...item, url: event.target.value } : item))}/></label>
            </div><div className="admin-roadmap-step-options"><label className={`admin-roadmap-option${step.optional ? ' selected' : ''}`}><input type="checkbox" checked={step.optional} onChange={event => update('steps', draft.steps.map((item, i) => i === index ? { ...item, optional: event.target.checked, required: event.target.checked ? false : item.required } : item))}/><span className="admin-roadmap-option-icon">{step.optional ? <Check size={16}/> : <Award size={16}/>}</span><span><b>Optional foundation</b><small>Learners can skip this certification.</small></span></label><label className={`admin-roadmap-option${step.required ? ' selected' : ''}`}><input type="checkbox" checked={step.required} disabled={step.optional} onChange={event => update('steps', draft.steps.map((item, i) => i === index ? { ...item, required: event.target.checked, optional: event.target.checked ? false : item.optional } : item))}/><span className="admin-roadmap-option-icon">{step.required ? <Check size={16}/> : <ArrowRight size={16}/>}</span><span><b>Required milestone</b><small>{step.optional ? 'Unavailable for optional steps.' : 'Mark this step as a required goal.'}</small></span></label></div>
          </fieldset>)}</div><button type="button" className="admin-roadmap-add-step" onClick={() => update('steps', [...draft.steps, blankStep()])} disabled={draft.steps.length >= 50}><Plus size={17}/>Add another milestone<span>{draft.steps.length}/50</span></button></section>
          <footer className="admin-roadmap-submit"><span>{draft.steps.length} {draft.steps.length === 1 ? 'milestone' : 'milestones'} in this roadmap</span><div>{draft.id && <button type="button" onClick={() => { setDraft(blankDraft()); setError(''); setSuccess('') }}>Cancel</button>}<button className="admin-roadmap-publish" disabled={busy}>{busy ? 'Saving…' : draft.id ? 'Save changes' : 'Publish roadmap'}<ArrowRight size={16}/></button></div></footer>
        </form>
      </section>
      <aside className="admin-roadmap-side-note"><div className="admin-roadmap-side-icon"><Building2 size={20}/></div><b>Made for every certification field</b><p>Add roadmaps for cloud, networking, programming, security, data, and any other discipline.</p><div><Check size={15}/>Provider and organization agnostic</div><div><Check size={15}/>Steps can link to official exam pages</div><div><Check size={15}/>Optional foundations are labeled for learners</div></aside>
    </div>
    <section className={`admin-roadmap-list-section${activeTab === 'existing' ? '' : ' is-hidden'}`}><div className="admin-roadmap-list-heading"><div><span className="admin-roadmap-kicker">PUBLISHED CATALOG</span><h2>Your roadmaps <small>{journeys.length}</small></h2></div><label className="admin-roadmap-search"><Search size={16}/><input aria-label="Search roadmaps" placeholder="Search title, provider, or tag" value={search} onChange={event => setSearch(event.target.value)}/></label></div>
      {visibleJourneys.length ? <div className="admin-roadmap-list">{visibleJourneys.map((journey, index) => <article className="admin-roadmap-list-card" key={idOf(journey) || index}><span className="admin-roadmap-list-icon"><MapIcon size={18}/></span><div className="admin-roadmap-list-copy"><span>{providerNames.get(String(journey.provider_id ?? '')) ?? String(journey.provider_id ?? 'Organization')}</span><b>{nameOf(journey)}</b><small>{journey.area || 'General'} <i>·</i> {journey.role || 'Open pathway'} <i>·</i> {(journey.steps as unknown[] | undefined)?.length ?? 0} milestones</small></div>{journey.summary && <p>{String(journey.summary)}</p>}<div className="admin-roadmap-list-actions"><button type="button" disabled={busy} onClick={() => edit(journey)}><Pencil size={15}/>Edit</button><a href="/certifications" target="_blank" rel="noreferrer" aria-label={`Preview public certification page for ${nameOf(journey)}`}><ExternalLink size={15}/></a><button type="button" className="danger" disabled={busy} aria-label={`Remove ${nameOf(journey)}`} onClick={() => void remove(journey)}><Trash2 size={15}/></button></div></article>)}</div> : <div className="admin-roadmap-empty"><MapIcon size={23}/><b>{search ? 'No matching roadmaps' : 'No roadmaps published yet'}</b><span>{search ? 'Try another provider, title, or topic.' : 'Add your first roadmap above. It will appear in the public catalog when published.'}</span></div>}
    </section>
  </>
}
