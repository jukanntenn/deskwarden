import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { vaultUnlock } from '../lib/settings';
import { useErrorHandler } from '../lib/errors/useErrorHandler';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';

const schema = z.object({ password: z.string().min(1) });
type FormValues = z.infer<typeof schema>;

interface UnlockFormProps {
  onSuccess: () => void;
}

export function UnlockForm({ onSuccess }: UnlockFormProps) {
  const { t } = useTranslation();
  const { handleError } = useErrorHandler();
  const [submitting, setSubmitting] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { password: '' },
  });

  const onSubmit = async (values: FormValues) => {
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

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('vault:unlock.title')}</h2>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t('vault:unlock.password')}</span>
        <Input type="password" autoComplete="current-password" {...register('password')} />
        {errors.password && (
          <span className="text-xs text-[var(--color-destructive)]">{errors.password.message}</span>
        )}
      </label>
      <Button type="submit" disabled={submitting}>
        {t('vault:unlock.submit')}
      </Button>
      {submitting && (
        <span className="text-xs text-[var(--color-muted-foreground)]">
          {t('vault:unlock.preparing')}
        </span>
      )}
    </form>
  );
}
