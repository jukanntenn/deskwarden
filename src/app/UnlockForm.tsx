import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import { LockKeyhole, LogOut, UserRound } from 'lucide-react';

import { vaultLogout, vaultUnlock } from '../lib/settings';
import { useErrorHandler } from '../lib/errors/useErrorHandler';
import { Button } from '../components/ui/button';
import { Field } from '../components/ui/field';
import { PasswordInput } from '../components/ui/password-input';

const unlockSchema = z.object({
  password: z.string().min(1, 'vault:validation.passwordRequired'),
});
type UnlockFormValues = z.infer<typeof unlockSchema>;

interface UnlockFormProps {
  /** Account email from the session status, shown to confirm the target. */
  email?: string | null;
  onSuccess: () => void;
  onSignedOut: () => void;
}

/** Master-password unlock card (spec 07 §3.6). */
export function UnlockForm({ email, onSuccess, onSignedOut }: UnlockFormProps) {
  const { t } = useTranslation();
  const { handleError } = useErrorHandler();
  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<UnlockFormValues>({
    resolver: zodResolver(unlockSchema),
    defaultValues: { password: '' },
  });

  const onSubmit = async (values: UnlockFormValues) => {
    setSubmitting(true);
    try {
      await vaultUnlock(values.password);
      onSuccess();
    } catch (e) {
      handleError(e);
    } finally {
      setSubmitting(false);
    }
  };

  const onSignOut = async () => {
    setSigningOut(true);
    try {
      await vaultLogout();
      onSignedOut();
    } catch (e) {
      handleError(e);
    } finally {
      setSigningOut(false);
    }
  };

  const passwordError = errors.password?.message ? t(errors.password.message) : undefined;

  return (
    <div className="border-border bg-card shadow-card animate-slide-up rounded-2xl border p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="bg-primary-soft text-primary-soft-foreground flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
          <LockKeyhole className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg leading-tight font-semibold tracking-tight">
            {t('vault:unlock.title')}
          </h2>
          <p className="text-muted-foreground mt-0.5 text-[13px] leading-snug">
            {t('vault:unlock.subtitle')}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-3">
        {email && (
          <div className="border-border bg-muted/50 flex items-center gap-2 rounded-xl border px-3 py-2 text-[13px]">
            <UserRound className="text-muted-foreground h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate font-medium">{t('vault:unlock.account', { email })}</span>
          </div>
        )}

        <Field label={t('vault:unlock.password')} htmlFor="unlock-password" error={passwordError}>
          <PasswordInput
            id="unlock-password"
            autoComplete="current-password"
            autoFocus
            placeholder={t('vault:unlock.passwordPlaceholder')}
            aria-invalid={passwordError ? true : undefined}
            aria-describedby={passwordError ? 'unlock-password-error' : undefined}
            {...register('password')}
          />
        </Field>

        <Button type="submit" className="w-full" loading={submitting}>
          {submitting ? t('vault:unlock.unlocking') : t('vault:unlock.submit')}
        </Button>

        {submitting && (
          <p role="status" className="text-muted-foreground text-center text-xs leading-snug">
            {t('vault:unlock.preparing')}
          </p>
        )}
      </form>

      <div className="border-border mt-3 flex justify-center border-t pt-3">
        <button
          type="button"
          onClick={() => void onSignOut()}
          disabled={submitting || signingOut}
          className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden />
          {signingOut ? t('vault:unlock.signingOut') : t('vault:unlock.signOut')}
        </button>
      </div>
    </div>
  );
}
