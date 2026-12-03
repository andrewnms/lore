import { useState } from 'react'
import { FileText } from '@phosphor-icons/react'
import { Ask, Bar, Button, Card, Carousel, Diff, Dock, ErrorNote, Field, Helper, Helpers, Kbd, Meta, Page, PixelBadge, Plate, Prose, Receipt, Row, Rows, Score, Sparkline, Table, Tabs, Tag, TextArea, Working } from '../ui'

const ROWS = [
  { id: 1, post: 'Your team already pays for Claude. Now everyone can use what it built.', channel: 'X', speaker: 'Founder', money: 1840 },
  { id: 2, post: 'Stop walking a teammate through setup. Share the thing in one line.', channel: 'LinkedIn', speaker: 'Founder', money: 920 },
  { id: 3, post: 'A cold email that reads like a person wrote it at 9 am with coffee.', channel: 'Email', speaker: 'Brand', money: 0 },
]

const STARTED = Date.now() - 12000

export function Kit() {
  const [tab, setTab] = useState<'waiting' | 'approved' | 'sent'>('waiting')
  const [picked, setPicked] = useState<number | null>(2)
  const [row, setRow] = useState(0)
  const [card, setCard] = useState(1)
  const [ask, setAsk] = useState('')
  return (
    <Page
      title="Kit"
      actions={
        <>
          <Button>No</Button>
          <Button variant="primary" kbd="⌘↵">
            Yes, it can go
          </Button>
        </>
      }
    >
      <div className="kit">
        <Carousel
          items={[
            { top: 'Week', big: '$42,800', foot: 'Money made' },
            { top: 'Hook', text: 'Made for the hours after launch.', foot: 'Approved' },
            { top: 'Swipe', text: 'Ritual, not routine.', foot: '9.2 s', tone: 'lime' as const },
          ]}
          at={card}
          onAt={setCard}
          render={(item) => <Card top={[item.top]} big={item.big} text={item.text} foot={[item.foot]} tone={item.tone} />}
        />
        <Dock side={<Meta items={[['Active', '214d'], ['Sales', '38']]} />} headline="Made for the hours after launch.">
          <Button variant="primary" kbd="⌘↵">
            Save it
          </Button>
        </Dock>
        <Ask value={ask} onChange={setAsk} onSubmit={() => setAsk('')} placeholder="What is the video about?" button="Write it" />
        <Rows>
          {['Watch our rivals', 'Write cold emails', 'Make a video'].map((label, i) => (
            <Row key={label} label={label} code={`${i + 1} Dec`} picked={row === i} onClick={() => setRow(i)} />
          ))}
        </Rows>
        <div className="kit-row">
          <Plate code="Buttons and tabs">
            <Tabs
              tabs={[
                { id: 'waiting', label: 'Waiting' },
                { id: 'approved', label: 'Approved' },
                { id: 'sent', label: 'Sent' },
              ]}
              value={tab}
              onChange={setTab}
            />
            <div className="kit-wrap">
              <Button variant="primary" size="big">
                Check them
              </Button>
              <Button size="big">No</Button>
              <Button variant="danger">Remove</Button>
            </div>
            <div className="kit-wrap">
              <Tag>Founder</Tag>
              <Tag tone="accent">Winner</Tag>
              <Tag tone="quiet">Can't trace</Tag>
              <Tag tone="alert">Rejected</Tag>
              <Kbd>J</Kbd>
              <Kbd>K</Kbd>
            </div>
          </Plate>
          <Plate code="Helpers and facts">
            <Helpers>
              <Helper>Make it shorter</Helper>
              <Helper note="E">Fix it myself</Helper>
            </Helpers>
            <Meta
              items={[
                ['Posts sent', '142'],
                ['Money made', '$1,480'],
                ["Can't trace", '21%', 'alert'],
              ]}
            />
          </Plate>
          <Plate code="Working and errors">
            <Working text="Reading team-brain.com" startedAt={STARTED} />
            <ErrorNote text="The site did not answer in 20 seconds." />
          </Plate>
        </div>
        <div className="kit-row">
          <Plate icon={FileText} code="Copy diff" right={<PixelBadge>04</PixelBadge>}>
            <Diff
              before="Introducing our revolutionary AI-powered workspace hub."
              after="Your AI builds all day. Now your whole team can use what it built."
              reason="Never say revolutionary. Say what the reader gets."
              tag="Approved"
            />
          </Plate>
          <Plate code="Writing">
            <Field label="Website" placeholder="team-brain.com" />
            <TextArea label="Why" rows={2} placeholder="One line on why" />
          </Plate>
          <Plate code="Drawn numbers">
            <Score value={8.7} label="Lore's grade" />
            <Score value={6.2} label="Lore's grade" />
            <Bar label="X" value={1840} max={2400} display="$1,840" />
            <Bar label="LinkedIn" value={920} max={2400} display="$920" />
            <Sparkline values={[3, 4, 3, 6, 5, 8, 7, 11]} />
            <div className="kit-wrap">
              <span className="kit-figure">$42,800</span>
              <Receipt>E12</Receipt>
              <PixelBadge>00:02.14</PixelBadge>
            </div>
          </Plate>
        </div>
        <Plate code="Prose">
          <Prose markdown={'## How you talk\n\nShort lines. **Say what the reader gets.** Never say *revolutionary*.'} />
        </Plate>
        <Plate code="Table">
          <Table
            columns={[
              { key: 'post', label: 'Post', render: (item) => item.post },
              { key: 'channel', label: 'Where', width: 140, render: (item) => item.channel },
              { key: 'speaker', label: 'Who', width: 140, render: (item) => item.speaker },
              { key: 'money', label: 'Money', align: 'right', width: 120, render: (item) => (item.money ? `$${item.money.toLocaleString()}` : "Can't trace") },
            ]}
            rows={ROWS}
            rowKey={(item) => item.id}
            selectedKey={picked}
            onRowClick={(item) => setPicked(item.id)}
          />
        </Plate>
      </div>
    </Page>
  )
}
