import { Component, Suspense, type ReactNode } from 'react'
import { ErrorNote, Page } from '../ui'

class Boundary extends Component<{ title: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <Page title={this.props.title}>
        <ErrorNote title="This screen broke" text={this.state.error.message} />
      </Page>
    )
  }
}

export function ScreenFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Boundary key={title} title={title}>
      <Suspense fallback={null}>{children}</Suspense>
    </Boundary>
  )
}
