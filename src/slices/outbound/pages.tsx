import { useState, type ChangeEvent } from 'react'
import type { Brand } from '../../core/brands'
import type { Draft } from '../../core/drafts'
import { ListChecks } from '@phosphor-icons/react'
import { BigNumber, Button, ErrorNote, Field, Meta, Note, Page, Plate, Select, Table, Tag, TextArea, Working } from '../../ui'
import { checkSearchTerms, type SearchTerm } from './ads'
import { dnsLines, readDomain, warmUpSteps, type MailHost } from './dns'
import { readPeople, savePeople, type ListRead } from './emails'
import { copy, pickFolder, useEscape, useJob } from './shared'
import { openPullRequest, type PagePayload, type PrResult } from './web'

function Back({ onBack }: { onBack: () => void }) {
  useEscape(onBack)
  return <Button onClick={onBack} kbd="Esc">Back</Button>
}

function Status({ job, error }: { job: { text: string; startedAt: number } | null; error: { headline: string; detail: string } | null }) {
  if (job) return <Working text={job.text} startedAt={job.startedAt} />
  if (error) return <ErrorNote title={error.headline} text={error.detail} />
  return null
}

export function ListPage({ brand, onBack }: { brand: Brand; onBack: () => void }) {
  const [read, setRead] = useState<(ListRead & { file: string }) | null>(null)
  const [saved, setSaved] = useState(false)
  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setSaved(false)
    setRead({ ...readPeople(await file.text()), file: file.name })
    event.target.value = ''
  }
  const use = async () => {
    if (!read) return
    await savePeople(brand.id, read.people)
    setSaved(true)
  }
  return (
    <Page title="Bring my own list" actions={<Back onBack={onBack} />}>
      <div className="ob-stack">
        <Plate>
          <Note>Needs an email column.</Note>
          <div className="ob-row">
            <label className="ui-button" data-variant={read ? 'quiet' : 'primary'}>
              <input className="ob-file" type="file" accept=".csv,text/csv" onChange={(e) => void pick(e)} />
              {read ? 'Pick another file' : 'Pick a CSV file'}
            </label>
            {read && read.people.length > 0 && (
              <Button variant="primary" onClick={() => void use()} disabled={saved}>
                {saved ? 'This is your list now' : `Use these ${read.people.length} people`}
              </Button>
            )}
          </div>
          {read && <Meta items={[['File', read.file], ['People', String(read.people.length)], ['Broken rows', String(read.broken.length), read.broken.length ? 'alert' : undefined]]} />}
        </Plate>
        {read && (
          <>
            {read.broken.length > 0 && (
              <Plate>
                <Table columns={[{ key: 'line', label: 'Row', width: 80, render: (b) => b.line }, { key: 'why', label: 'What is wrong', render: (b) => b.why }]} rows={read.broken} rowKey={(b) => b.line} />
              </Plate>
            )}
            {read.people.length > 0 && (
              <Plate>
                <Table
                  columns={[
                    { key: 'email', label: 'Email', render: (p) => <span className="ob-mono">{p.email}</span> },
                    { key: 'name', label: 'Name', render: (p) => p.name },
                    { key: 'company', label: 'Company', render: (p) => p.company },
                    { key: 'role', label: 'Role', render: (p) => p.role },
                  ]}
                  rows={read.people.slice(0, 50)}
                  rowKey={(p) => p.email}
                />
              </Plate>
            )}
          </>
        )}
      </div>
    </Page>
  )
}

export function AddressPage({ onBack }: { onBack: () => void }) {
  const [input, setInput] = useState('')
  const [host, setHost] = useState<MailHost>('google')
  const [copied, setCopied] = useState('')
  const domain = readDomain(input)
  const lines = domain ? dnsLines(domain, host) : []
  const grab = (key: string, text: string) => void copy(text).then(() => setCopied(key))
  return (
    <Page title="Set up an address to send from" actions={<Back onBack={onBack} />}>
      <div className="ob-stack">
        <Plate>
          <div className="ob-row">
            <Field label="Sending domain" placeholder="tryteambrain.com" value={input} onChange={(e) => setInput(e.target.value)} error={input && !domain ? 'That does not look like a domain' : undefined} autoFocus />
            <Select<MailHost> label="Email provider" value={host} onChange={setHost} options={[{ value: 'google', label: 'Google Workspace' }, { value: 'microsoft', label: 'Microsoft 365' }]} />
          </div>
        </Plate>
        {domain && (
          <>
            <Plate>
              <Note>Add these to your domain's DNS.</Note>
              <Table
                columns={[
                  { key: 'what', label: 'What', width: 110, render: (l) => <strong>{l.what}</strong> },
                  { key: 'type', label: 'Type', width: 70, render: (l) => <span className="ob-code">{l.type}</span> },
                  { key: 'host', label: 'Name', render: (l) => <code className="ob-record">{l.host}</code> },
                  { key: 'value', label: 'Value', render: (l) => (<><code className="ob-record">{l.value}</code><span className="ob-note">{l.note}</span></>) },
                  { key: 'copy', label: '', width: 90, align: 'right', render: (l) => l.copy && <Button onClick={() => grab(l.host, l.value)}>{copied === l.host ? 'Copied' : 'Copy'}</Button> },
                ]}
                rows={lines}
                rowKey={(l) => l.host}
              />
            </Plate>
            <Plate icon={ListChecks} code="Before the first email" right={<Button onClick={() => grab('warm', warmUpSteps().join('\n'))}>{copied === 'warm' ? 'Copied' : 'Copy'}</Button>}>
              <ol className="ob-steps">
                {warmUpSteps().map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </Plate>
          </>
        )}
      </div>
    </Page>
  )
}

const MARK_WORDS = { buy: 'Ready to buy', waste: 'Wastes money', unsure: 'Not sure' } as const

export function TermsPage({ brand, onBack }: { brand: Brand; onBack: () => void }) {
  const [text, setText] = useState('')
  const [terms, setTerms] = useState<SearchTerm[] | null>(null)
  const [copied, setCopied] = useState(false)
  const { job, failure, run } = useJob()
  const check = () =>
    run('Reading the searches', 'Lore could not check the searches', async () => {
      const result = await checkSearchTerms(brand.id, text)
      setTerms(result.terms)
      return result.terms ? null : result.error
    }, () => void check())
  const waste = terms?.filter((t) => t.mark === 'waste') ?? []
  const cost = waste.reduce((sum, t) => sum + t.cost, 0)
  return (
    <Page title="Check my search terms" actions={<Back onBack={onBack} />}>
      <div className="ob-stack">
        <Plate>
          <TextArea label="Google Ads search terms report" hint="Insights and reports, Search terms, Download CSV" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="ob-row">
            <Button variant="primary" onClick={() => void check()} disabled={!text.trim() || !!job}>Check them</Button>
            {waste.length > 0 && (
              <Button onClick={() => void copy(waste.map((t) => `[${t.term}]`).join('\n')).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy as negatives'}</Button>
            )}
          </div>
          <Status job={job} error={failure} />
        </Plate>
        {terms && (
          <Plate>
            <div className="ob-row ob-numbers">
              <BigNumber value={terms.filter((t) => t.mark === 'buy').length} label="Ready to buy" />
              <BigNumber value={waste.length} label={`Waste $${cost.toFixed(2)}`} />
              <BigNumber value={terms.filter((t) => t.mark === 'unsure').length} label="Not sure" />
            </div>
            <Table
              columns={[
                { key: 'term', label: 'Search', render: (t) => t.term },
                { key: 'clicks', label: 'Clicks', align: 'right', width: 70, render: (t) => t.clicks },
                { key: 'cost', label: 'Cost', align: 'right', width: 80, render: (t) => `$${t.cost.toFixed(2)}` },
                { key: 'mark', label: '', width: 130, render: (t) => <Tag tone={t.mark === 'waste' ? 'alert' : t.mark === 'buy' ? 'accent' : 'quiet'}>{MARK_WORDS[t.mark]}</Tag> },
                { key: 'why', label: 'Why', render: (t) => `${t.why}${t.by === 'ai' ? ' (Lore guessed)' : ''}` },
              ]}
              rows={terms}
              rowKey={(t) => t.term}
            />
          </Plate>
        )}
      </div>
    </Page>
  )
}

export function PrPage({ brand, items, onBack }: { brand: Brand; items: { draft: Draft; page: PagePayload }[]; onBack: () => void }) {
  const [repo, setRepo] = useState('')
  const [result, setResult] = useState<PrResult | null>(null)
  const { job, failure, run } = useJob()
  const make = () =>
    run('Making the pull request', 'Lore could not make the pull request', async () => {
      setResult(await openPullRequest(repo.trim(), brand.name, items))
      return null
    }, () => void make())
  return (
    <Page title="Open a pull request" actions={<Back onBack={onBack} />}>
      <div className="ob-stack">
        <Plate>
          <Note>A new branch. Never main.</Note>
          <div className="ob-row">
            <Field label="Site folder" placeholder="/Users/you/code/my-site" value={repo} onChange={(e) => setRepo(e.target.value)} autoFocus />
            <Button onClick={() => void pickFolder().then((picked) => picked && setRepo(picked))} disabled={!!job}>Pick folder</Button>
            <Button variant="primary" onClick={() => void make()} disabled={!repo.trim() || !!job}>Open pull request</Button>
          </div>
          <Status job={job} error={failure} />
          {result && (
            <>
              <Meta items={[['Branch', result.branch], ['Commit', result.commit], ['Pull request', result.url ?? 'Not opened', result.url ? undefined : 'alert']]} />
              <Note>{result.detail}</Note>
            </>
          )}
        </Plate>
      </div>
    </Page>
  )
}
