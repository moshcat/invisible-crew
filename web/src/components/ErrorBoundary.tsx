import { Component, type ErrorInfo, type ReactNode } from 'react'
import ErrorState from './ErrorState.tsx'

type ErrorBoundaryProps = {
  children: ReactNode
  /**
   * What to render after a child throws. A function receives `reset`, which
   * renders the children again. Defaults to the generic `ErrorState` with retry.
   */
  fallback?: ReactNode | ((reset: () => void) => ReactNode)
  /** Called once per caught error, e.g. to log it in development. */
  onError?: (error: unknown, info: ErrorInfo) => void
}

type ErrorBoundaryState = {
  failed: boolean
}

/**
 * Contains a render failure to its own subtree, so the rest of the page keeps
 * rendering (Requirement 14.14). The thrown value is never shown to the user;
 * the fallback uses catalog text only (Requirement 21.4).
 *
 * React only supports error boundaries as class components.
 */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    this.props.onError?.(error, info)
  }

  reset = (): void => {
    this.setState({ failed: false })
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    const { fallback } = this.props
    if (typeof fallback === 'function') return fallback(this.reset)
    if (fallback !== undefined) return fallback
    return <ErrorState onRetry={this.reset} />
  }
}
