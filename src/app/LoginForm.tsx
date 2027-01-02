import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import { KeyRound, LockKeyhole, Mail, ShieldCheck, Smartphone, Usb } from 'lucide-react';

import { vaultLogin } from '../lib/settings';
import { parseError } from '../lib/errors/schema';
import { useErrorHandler } from '../lib/errors/useErrorHandler';
import { cn } from '../lib/utils';
import { Alert } from '../components/ui/alert';
import { Button } from '../components/ui/button';
import { Field } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { PasswordInput } from '../components/ui/password-input';
import { ServerPicker } from './ServerPicker';
import type { LoginOutcome, ServerDiagnosis, TwoFactorProvider } from '../lib/types';

/**
 * Validation messages are i18n keys so they re-render in the active language.
 * The form is `noValidate`; zod owns all user-facing validation.
 */
const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'vault:validation.emailRequired')
    .email('vault:validation.emailInvalid'),
  password: z.string().min(1, 'vault:validation.passwordRequired'),
  code: z.string().optional(),
});
type LoginFormValues = z.infer<typeof loginSchema>;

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

/** Small provider glyph shown next to each verification method. */
function ProviderIcon({ method }: { method: number }) {
  if (method === 0) return <Smartphone className="h-3.5 w-3.5" aria-hidden />;
  if (method === 1) return <Mail className="h-3.5 w-3.5" aria-hidden />;
  if (method === 2) return <ShieldCheck className="h-3.5 w-3.5" aria-hidden />;
  if (method === 3) return <Usb className="h-3.5 w-3.5" aria-hidden />;
  return <KeyRound className="h-3.5 w-3.5" aria-hidden />;
}

interface LoginFormProps {
  defaultEmail?: string;
  onSuccess: (email: string) => void;
  /** Server facts for the login screen's server control. */
  server?: ServerDiagnosis | null;
  /** Re-probe diagnostics + status after the server address changed. */
  onServerChanged?: () => void;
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
 *   user has to choose one. Either way the verification step appears.
 * * `VAULT_TWO_FACTOR_METHOD_UNAVAILABLE` → the chosen method is not
 *   enrolled; the picker stays so another one can be tried.
 */
export function LoginForm({
  defaultEmail = '',
  onSuccess,
  server = null,
  onServerChanged,
}: LoginFormProps) {
  const { t } = useTranslation();
  const { handleError } = useErrorHandler();
  const [providers, setProviders] = useState<TwoFactorProvider[]>([]);
  const [method, setMethod] = useState<number>(DEFAULT_METHOD);
  const [codeSent, setCodeSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sending, setSending] = useState(false);
  const [serverOpen, setServerOpen] = useState(false);
  const [recovery, setRecovery] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setFocus,
    getValues,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: defaultEmail, password: '', code: '' },
  });

  /** Apply a successful (non-error) login outcome. */
  const applyOutcome = (outcome: LoginOutcome, email: string) => {
    if (outcome.status === 'loggedIn') {
      onSuccess(email);
      return;
    }
    setCodeSent(true);
    setFocus('code');
  };

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitting(true);
    setCodeSent(false);
    setRecovery(false);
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
      applyOutcome(outcome, values.email);
    } catch (e: unknown) {
      // Structured 2FA: parse via the shared zod schema (consistent with
      // useErrorHandler) and detect the providers list in the context.
      const parsed = parseError(e);
      if (parsed.code === 'VAULT_SERVER_UNCONFIGURED') {
        // No server configured → the CLI targeted Bitwarden cloud and the
        // cloud rejected the account. Guide the user to the right server
        // inline instead of toasting "invalid password"; the picker retries
        // the sign-in automatically once a server is saved.
        setRecovery(true);
        setServerOpen(true);
      } else if (parsed.code === 'VAULT_TWO_FACTOR_REQUIRED') {
        // Reaching the verification step is expected, not an error: switch to
        // the code form without an error toast.
        const list = (parsed.context?.providers as TwoFactorProvider[] | undefined) ?? [];
        setProviders(list);
        setValue('code', '');
      } else if (
        parsed.code === 'VAULT_TWO_FACTOR_INVALID' ||
        parsed.code === 'VAULT_TWO_FACTOR_METHOD_UNAVAILABLE'
      ) {
        // Keep the provider picker and the code field for a retry.
        setValue('code', '');
        handleError(e);
      } else {
        handleError(e);
      }
    } finally {
      setSubmitting(false);
    }
  };

  /** Ask the server to deliver an email code (Email provider only). */
  const onSendCode = async () => {
    const email = watch('email');
    const password = watch('password');
    setSending(true);
    setCodeSent(false);
    try {
      const outcome = await vaultLogin(email, password, EMAIL_METHOD, undefined);
      applyOutcome(outcome, email);
    } catch (e: unknown) {
      handleError(e);
    } finally {
      setSending(false);
    }
  };

  /** Leave the verification step and go back to the credentials. */
  const resetChallenge = () => {
    setProviders([]);
    setCodeSent(false);
    setRecovery(false);
    setServerOpen(false);
    setValue('code', '');
    setFocus('password');
  };

  /** A server was saved: re-probe diagnostics and, after a rejected sign-in,
   *  retry immediately with the credentials still in the form. */
  const handleServerSaved = () => {
    setServerOpen(false);
    onServerChanged?.();
    if (!recovery) return;
    const values = getValues();
    if (values.email.trim().length > 0 && values.password.length > 0) {
      void onSubmit(values);
    }
  };

  const pending = providers.length > 0;
  const currentEmail = watch('email');
  const ready = Boolean(currentEmail) && Boolean(watch('password'));
  const emailError = errors.email?.message ? t(errors.email.message) : undefined;
  const passwordError = errors.password?.message ? t(errors.password.message) : undefined;

  return (
    <div
      className={cn(
        'border-border bg-card shadow-card animate-slide-up rounded-2xl border',
        serverOpen ? 'p-3.5' : 'p-5'
      )}
    >
      <div className={cn('flex items-start gap-3', serverOpen ? 'mb-2' : 'mb-4')}>
        {!serverOpen && (
          <span className="bg-primary-soft text-primary-soft-foreground flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
            <LockKeyhole className="h-5 w-5" aria-hidden />
          </span>
        )}
        <div className="min-w-0">
          <h2
            className={cn(
              'leading-tight font-semibold tracking-tight',
              serverOpen ? 'text-base' : 'text-lg'
            )}
          >
            {t('vault:login.title')}
          </h2>
          {!pending && !serverOpen && (
            <p className="text-muted-foreground mt-0.5 text-[13px] leading-snug">
              {t('vault:login.subtitle')}
            </p>
          )}
        </div>
      </div>

      {!pending && (
        <ServerPicker
          server={server}
          open={serverOpen}
          onOpenChange={setServerOpen}
          guidance={recovery}
          onSaved={handleServerSaved}
          disabled={submitting}
        />
      )}

      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        className={cn('flex flex-col', serverOpen ? 'gap-1.5' : 'gap-3')}
      >
        {!pending ? (
          <>
            <Field label={t('vault:login.email')} htmlFor="login-email" error={emailError}>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                autoFocus
                placeholder={t('vault:login.emailPlaceholder')}
                aria-invalid={emailError ? true : undefined}
                aria-describedby={emailError ? 'login-email-error' : undefined}
                className={serverOpen ? 'h-9' : undefined}
                {...register('email')}
              />
            </Field>
            <Field label={t('vault:login.password')} htmlFor="login-password" error={passwordError}>
              <PasswordInput
                id="login-password"
                autoComplete="current-password"
                placeholder={t('vault:login.passwordPlaceholder')}
                aria-invalid={passwordError ? true : undefined}
                aria-describedby={passwordError ? 'login-password-error' : undefined}
                className={serverOpen ? 'h-9' : undefined}
                {...register('password')}
              />
            </Field>
            <Button
              type="submit"
              className={cn('mt-1 w-full', serverOpen && 'h-9')}
              loading={submitting}
              disabled={submitting || !ready}
            >
              {submitting ? t('vault:login.signingIn') : t('vault:login.submit')}
            </Button>
          </>
        ) : (
          <>
            <div className="border-border bg-muted/50 flex items-center justify-between gap-2 rounded-xl border px-3 py-2">
              <span className="flex min-w-0 items-center gap-2">
                <Mail className="text-muted-foreground h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="truncate text-[13px] font-medium">{currentEmail}</span>
              </span>
              <button
                type="button"
                onClick={resetChallenge}
                className="text-primary hover:bg-primary-soft focus-visible:ring-ring shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                {t('vault:login.changeAccount')}
              </button>
            </div>

            <Alert variant="info" className="py-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span className="text-xs leading-relaxed">{t('vault:login.twoFactorHint')}</span>
            </Alert>

            <div className="flex flex-col gap-1.5">
              <span className="text-foreground text-[13px] leading-none font-medium">
                {t('vault:login.twoFactorMethod')}
              </span>
              <div
                role="group"
                aria-label={t('vault:login.twoFactorMethod')}
                className="flex flex-wrap gap-1.5"
              >
                {providers.map((p) => (
                  <button
                    key={p.method}
                    type="button"
                    aria-pressed={method === p.method}
                    onClick={() => {
                      setMethod(p.method);
                      setCodeSent(false);
                    }}
                    className={cn(
                      'focus-visible:ring-ring inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                      method === p.method
                        ? 'border-primary/40 bg-primary-soft text-primary-soft-foreground'
                        : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                    )}
                  >
                    <ProviderIcon method={p.method} />
                    {t(PROVIDER_LABEL_KEYS[p.method] ?? 'vault:login.providerUnknown')}
                  </button>
                ))}
              </div>
            </div>

            <Field label={t('vault:login.twoFactor')} htmlFor="login-code">
              <Input
                id="login-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                placeholder={t('vault:login.codePlaceholder')}
                {...register('code')}
              />
            </Field>

            <div className="flex gap-2">
              <Button
                type="submit"
                className="flex-1"
                loading={submitting}
                disabled={submitting || sending || !ready}
              >
                {t('vault:login.submitWithCode')}
              </Button>
              {method === EMAIL_METHOD && (
                <Button
                  type="button"
                  variant="outline"
                  loading={sending}
                  disabled={sending || submitting || !ready}
                  onClick={onSendCode}
                >
                  {sending ? t('vault:login.sendingCode') : t('vault:login.sendCode')}
                </Button>
              )}
            </div>

            {codeSent && (
              <p role="status" className="text-muted-foreground text-xs leading-snug">
                {t('vault:login.twoFactorCodeSent')}
              </p>
            )}
          </>
        )}
      </form>

      {!pending && !serverOpen && (
        <p className="text-muted-foreground mt-4 flex items-start gap-1.5 text-[11px] leading-relaxed">
          <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          {t('vault:login.sessionNote')}
        </p>
      )}
    </div>
  );
}
