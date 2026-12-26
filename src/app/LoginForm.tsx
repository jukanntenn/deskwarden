import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';

import { vaultLogin } from '../lib/settings';
import { parseError } from '../lib/errors/schema';
import { useErrorHandler } from '../lib/errors/useErrorHandler';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import type { LoginOutcome, TwoFactorProvider } from '../lib/types';

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  code: z.string().optional(),
});
type FormValues = z.infer<typeof schema>;

/**
 * i18n key per two-step provider id (Bitwarden's `TwoFactorProviderType`:
 * 0 = Authenticator/TOTP, 1 = Email, 2 = Duo, 3 = YubiKey).
 */
const PROVIDER_LABEL_KEYS: Record<number, string> = {
  0: 'vault:login.providerAuthenticator',
  1: 'vault:login.providerEmail',
  2: 'vault:login.providerDuo',
  3: 'vault:login.providerYubiKey',
};

/** The provider whose code has to be requested before it can be entered. */
const EMAIL_METHOD = 1;

/** The provider used unless the user picks another one. */
const DEFAULT_METHOD = 0;

interface LoginFormProps {
  defaultEmail?: string;
  onSuccess: () => void;
}

/**
 * Login form with structured two-step driving (spec 03 §3.5, 08 §3.3).
 *
 * `bw login` does not report the account's enrolled providers in its
 * `--response` envelope, so the flow is driven by the CLI's own answers:
 *
 * * no challenge → the account has no two-step verification.
 * * `VAULT_TWO_FACTOR_REQUIRED` → a code is missing (the CLI picked the
 *   account's only provider) or the account has several providers and the
 *   user has to choose one. Either way the provider picker and the code
 *   field appear.
 * * `VAULT_TWO_FACTOR_METHOD_UNAVAILABLE` → the chosen method is not
 *   enrolled; the picker stays so another one can be tried.
 */
export function LoginForm({ defaultEmail = '', onSuccess }: LoginFormProps) {
  const { t } = useTranslation();
  const { handleError } = useErrorHandler();
  const [providers, setProviders] = useState<TwoFactorProvider[]>([]);
  const [method, setMethod] = useState<number>(DEFAULT_METHOD);
  const [codeSent, setCodeSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sending, setSending] = useState(false);

  const { register, handleSubmit, watch, setValue, setFocus } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: defaultEmail, password: '', code: '' },
  });

  /** Apply a successful (non-error) login outcome. */
  const applyOutcome = (outcome: LoginOutcome) => {
    if (outcome.status === 'loggedIn') {
      onSuccess();
      return;
    }
    setCodeSent(true);
    setFocus('code');
  };

  const onSubmit = async (values: FormValues) => {
    setSubmitting(true);
    setCodeSent(false);
    try {
      // The first attempt names no method: that is how the app finds out
      // whether the account uses two-step verification at all, and whether
      // it has to ask the user to pick a provider.
      const challenge = providers.length > 0;
      const outcome = await vaultLogin(
        values.email,
        values.password,
        challenge ? method : undefined,
        challenge ? values.code || undefined : undefined
      );
      applyOutcome(outcome);
    } catch (e: unknown) {
      // Structured 2FA: parse via the shared zod schema (consistent with
      // useErrorHandler) and detect the providers list in the context.
      const parsed = parseError(e);
      if (parsed.code === 'VAULT_TWO_FACTOR_REQUIRED') {
        const list = (parsed.context?.providers as TwoFactorProvider[] | undefined) ?? [];
        setProviders(list);
        setValue('code', '');
        setFocus('code');
      } else if (
        parsed.code === 'VAULT_TWO_FACTOR_INVALID' ||
        parsed.code === 'VAULT_TWO_FACTOR_METHOD_UNAVAILABLE'
      ) {
        // Keep the provider picker and the code field for a retry.
        setValue('code', '');
      }
      handleError(e);
    } finally {
      setSubmitting(false);
    }
  };

  /** Ask the server to deliver an email code (Email provider only). */
  const onSendCode = async () => {
    const email = watch('email');
    const password = watch('password');
    if (!email || !password) return;
    setSending(true);
    try {
      const outcome = await vaultLogin(email, password, EMAIL_METHOD, undefined);
      applyOutcome(outcome);
    } catch (e: unknown) {
      handleError(e);
    } finally {
      setSending(false);
    }
  };

  const pending = providers.length > 0;
  const ready = Boolean(watch('email')) && Boolean(watch('password'));

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('vault:login.title')}</h2>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t('vault:login.email')}</span>
        <Input type="email" autoComplete="email" {...register('email')} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t('vault:login.password')}</span>
        <Input type="password" autoComplete="current-password" {...register('password')} />
      </label>

      {pending && (
        <div className="flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--color-border)] p-3 text-sm">
          <span className="font-medium">{t('vault:login.twoFactorMethod')}</span>
          <div className="flex flex-wrap gap-2">
            {providers.map((p) => (
              <Button
                key={p.method}
                type="button"
                size="sm"
                variant={method === p.method ? 'primary' : 'outline'}
                onClick={() => {
                  setMethod(p.method);
                  setCodeSent(false);
                }}
              >
                {t(PROVIDER_LABEL_KEYS[p.method] ?? 'vault:login.providerUnknown')}
              </Button>
            ))}
          </div>
        </div>
      )}

      {pending && (
        <label className="flex flex-col gap-1 text-sm">
          <span>{t('vault:login.twoFactor')}</span>
          <Input inputMode="numeric" autoComplete="one-time-code" {...register('code')} />
        </label>
      )}

      {codeSent && (
        <span className="text-xs text-[var(--color-muted-foreground)]">
          {t('vault:login.twoFactorCodeSent')}
        </span>
      )}

      <div className="flex items-center gap-2">
        <Button type="submit" disabled={submitting || !ready}>
          {pending ? t('vault:login.submitWithCode') : t('vault:login.submit')}
        </Button>
        {pending && method === EMAIL_METHOD && (
          <Button
            type="button"
            variant="outline"
            disabled={sending || submitting || !ready}
            onClick={onSendCode}
          >
            {t('vault:login.sendCode')}
          </Button>
        )}
      </div>
    </form>
  );
}
