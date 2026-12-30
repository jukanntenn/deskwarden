import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw, TriangleAlert } from 'lucide-react';

import i18n from '../lib/i18n';
import { Button } from './ui/button';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}
interface State {
  hasError: boolean;
}

/** Catches render errors and shows a recoverable fallback (spec 01 §3.3). */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error('[ErrorBoundary]', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    if (this.props.fallback) {
      return this.props.fallback;
    }
    return (
      <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 p-6 text-center">
        <span className="bg-destructive-soft text-destructive-soft-foreground flex h-11 w-11 items-center justify-center rounded-xl">
          <TriangleAlert className="h-5 w-5" aria-hidden />
        </span>
        <h2 className="text-base font-semibold tracking-tight">{i18n.t('common:crash.title')}</h2>
        <p className="text-muted-foreground max-w-sm text-sm">
          {i18n.t('common:crash.description')}
        </p>
        <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          {i18n.t('common:crash.reload')}
        </Button>
      </div>
    );
  }
}
