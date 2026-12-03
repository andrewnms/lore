import { useCallback, useEffect, useState } from 'react'
import { useBrand } from '../../core/brands'
import type { Draft } from '../../core/drafts'
import type { ScreenProps } from '../types'
import { Button, Dock, Empty, Scene } from '../../ui'
import { AdsScene } from './ads-scene'
import { EmailsScene, type OutboundView } from './emails-scene'
import { AddressPage, ListPage, PrPage, TermsPage } from './pages'
import { WebScene } from './web-scene'
import { latestPages, type PagePayload } from './web'
import './outbound.css'

export default function OutboundScreen({ go }: ScreenProps) {
  const { brand } = useBrand()
  const [view, setView] = useState<OutboundView>('emails')
  const [pages, setPages] = useState<{ draft: Draft; page: PagePayload }[]>([])
  const brandId = brand?.id
  const loadPages = useCallback(() => {
    if (brandId) void latestPages(brandId).then(setPages)
  }, [brandId])
  useEffect(loadPages, [loadPages])

  if (!brand)
    return (
      <Scene dock={<Dock headline="Tell Lore who you are first"><Button variant="primary" size="big" onClick={() => go('drop')}>Add a brand</Button></Dock>}>
        <Empty title="No brand yet" />
      </Scene>
    )

  const back = (to: OutboundView) => () => setView(to)
  if (view === 'list') return <ListPage brand={brand} onBack={back('emails')} />
  if (view === 'address') return <AddressPage onBack={back('emails')} />
  if (view === 'terms') return <TermsPage brand={brand} onBack={back('ads')} />
  if (view === 'pr') return <PrPage brand={brand} items={pages} onBack={back('web')} />
  if (view === 'ads') return <AdsScene key={brand.id} brand={brand} go={go} open={setView} />
  if (view === 'web') return <WebScene key={brand.id} brand={brand} go={go} open={setView} items={pages} reload={loadPages} />
  return <EmailsScene key={brand.id} brand={brand} go={go} open={setView} />
}
