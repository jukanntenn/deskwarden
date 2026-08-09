import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { formatError } from './codes';
import { parseError } from './schema';

export { parseError };

/** Hook returning a `handleError` that toasts a localized message. */
export function useErrorHandler() {
  const { t } = useTranslation();
  return {
    handleError: useCallback(
      (e: unknown) => {
        const parsed = parseError(e);
        const { title, description, suggestion } = formatError(parsed, t);
        toast.error(title, {
          description: suggestion ? `${description}\n${suggestion}` : description,
        });
        if (import.meta.env.DEV) {
          // eslint-disable-next-line no-console
          console.error('[Error]', parsed);
        }
      },
      [t]
    ),
  };
}
