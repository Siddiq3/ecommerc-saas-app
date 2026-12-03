import { AgriRoute } from '../../src/components/agri.jsx';
import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { updateBusinessSchema } from '@storeflick/validation';
import { Screen } from '../../src/components/Screen.jsx';
import { Alert, Button, Caption, ErrorState, Field } from '../../src/components/ui.jsx';
import { SkeletonCard } from '../../src/components/Skeleton.jsx';
import { useToast } from '../../src/components/Toast.jsx';
import { useAuth } from '../../src/state/auth.jsx';
import { useT } from '../../src/state/locale.jsx';
import { useAction, useAsync } from '../../src/lib/useAsync.js';
import { businesses as businessesApi } from '../../src/api/endpoints.js';
import { space } from '../../src/theme.js';

const FIELDS = ['fertilizer', 'pesticide', 'seed'];

/**
 * A fertilizer shop's GSTIN and dealer licences (fertilizer, pesticide, seed), printed on every bill as the
 * Fertilizer Control Order and the Insecticides Rules ask. The owner's to change (business:write); the API checks it.
 */
export default function LicencesRoute() {
  return <AgriRoute><Licences /></AgriRoute>;
}

function Licences() {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const { businessId } = useAuth();
  const { data, error, loading, reload } = useAsync(() => (businessId ? businessesApi.get(businessId) : null), [businessId]);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!data || form) return;
    const business = data.business ?? data;
    setForm({ gstin: business.gstin ?? '', ...Object.fromEntries(FIELDS.map((k) => [k, business.licences?.[k] ?? ''])) });
  }, [data, form]);

  const set = (key) => (value) => { setForm((f) => ({ ...f, [key]: value })); setErrors((e) => ({ ...e, [key]: undefined })); };

  const { run: save, pending: saving, error: saveError } = useAction(async () => {
    const body = { gstin: form.gstin.trim(), licences: Object.fromEntries(FIELDS.map((k) => [k, form[k].trim()])) };
    const result = updateBusinessSchema.safeParse(body);
    if (!result.success) {
      setErrors(Object.fromEntries(result.error.issues.map((i) => [i.path.at(-1), i.path[0] === 'gstin'
        ? t('Enter a valid 15-character GSTIN')
        : t('Use letters, digits, spaces or / . - in the licence number')])));
      return;
    }
    await businessesApi.update(businessId, result.data);
    toast.success(t('Saved'));
    router.back();
  });

  if (error) return <Screen><ErrorState onRetry={reload} /></Screen>;
  if (loading || !form) return <Screen><SkeletonCard /></Screen>;

  return (
    <Screen footer={<Button title={t('Save')} size="lg" loading={saving} onPress={() => save().catch(() => undefined)} />}>
      <Alert message={saveError ? (saveError.message || t('Something went wrong. Try again.')) : null} />
      <Caption style={{ marginBottom: space.lg }}>{t('Printed on every bill. Leave empty what your shop does not have.')}</Caption>
      <Field label={t('GSTIN (optional)')} value={form.gstin} onChangeText={(v) => set('gstin')(v.toUpperCase())} maxLength={15}
        autoCapitalize="characters" autoCorrect={false} placeholder="36ABCDE1234F1Z5" error={errors.gstin} latin voice={false} />
      <Field label={t('Fertilizer licence no')} value={form.fertilizer} onChangeText={set('fertilizer')} maxLength={40}
        autoCapitalize="characters" autoCorrect={false} error={errors.fertilizer} latin voice={false} />
      <Field label={t('Pesticide licence no')} value={form.pesticide} onChangeText={set('pesticide')} maxLength={40}
        autoCapitalize="characters" autoCorrect={false} error={errors.pesticide} latin voice={false} />
      <Field label={t('Seed licence no')} value={form.seed} onChangeText={set('seed')} maxLength={40}
        autoCapitalize="characters" autoCorrect={false} error={errors.seed} latin voice={false} />
    </Screen>
  );
}
