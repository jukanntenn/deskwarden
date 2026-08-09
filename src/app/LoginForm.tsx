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
import type { TwoFactorProvider } from '../lib/types';

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totp: z.string().optional(),
});
type FormValues = z.infer<typeof schema>;

interface LoginFormProps {
  defaultEmail?: string;
  onSuccess: () => void;
}

/**
 * Login form with structured 2FA driving (spec 03 §3.5, 08 §3.3). When `bw
 * login` returns `VAULT_TWO_FACTOR_REQUIRED`, the providers list renders the
 * matching input (TOTP first version) and the user re-submits with the code.
 */
export function LoginForm({ defaultEmail = '', onSuccess }: LoginFormProps) {
  const { t } = useTranslation();
  const { handleError } = useErrorHandler();
  const [twoFactorProviders, setTwoFactorProviders] = useState<TwoFactorProvider[] | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { register, handleSubmit, watch, setValue } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: defaultEmail, password: '', totp: '' },
  });

  const onSubmit = async (values: FormValues) => {
    setSubmitting(true);
    try {
      await vaultLogin(values.email, values.password, values.totp || undefined);
      onSuccess();
    } catch (e: unknown) {
      // Structured 2FA: parse via the shared zod schema (consistent with
      // useErrorHandler) and detect the providers list in context.
      const parsed = parseError(e);
      if (parsed.code === 'VAULT_TWO_FACTOR_REQUIRED') {
        setTwoFactorProviders((parsed.context?.providers as TwoFactorProvider[] | undefined) ?? []);
      } else {
        if (parsed.code === 'VAULT_TWO_FACTOR_INVALID' && twoFactorProviders) {
          // Keep the TOTP input visible for a retry, but clear the stale code.
          setValue('totp', '');
        }
        handleError(e);
      }
    } finally {
      setSubmitting(false);
    }
  };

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
      {twoFactorProviders && twoFactorProviders.length > 0 && (
        <label className="flex flex-col gap-1 text-sm">
          <span>{t('vault:login.twoFactor')}</span>
          <Input inputMode="numeric" autoComplete="one-time-code" {...register('totp')} />
        </label>
      )}
      <Button type="submit" disabled={submitting || !watch('email') || !watch('password')}>
        {t('vault:login.submit')}
      </Button>
    </form>
  );
}
