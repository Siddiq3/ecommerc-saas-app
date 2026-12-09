import { AgriRoute } from '../../src/components/agri.jsx';
import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { updateBusinessSchema } from '@storeflick/validation';
import { Screen } from '../../src/components/Screen.jsx';
import { Alert, Button, Caption, ErrorState, Field } from '../../src/components/ui.jsx';
import { SkeletonCard } from '../../src/components/Skeleton.jsx';
import { useToast } from '../../src/components/Toast.jsx';
import { useAuth } from '../../src/state/auth.jsx';
import { usePlan } from '../../src/state/plan.jsx';
import { useT } from '../../src/state/locale.jsx';
import { useAction, useAsync } from '../../src/lib/useAsync.js';
import { businesses as businessesApi } from '../../src/api/endpoints.js';
import { space } from '../../src/theme.js';
import { msg } from '../../src/lib/i18n.js';

/** The licences each kind of shop prints, with their labels: a fertilizer dealer's, or a pharmacy's drug licences. */
const AGRI_FIELDS = [['fertilizer', msg('Fertilizer licence no')], ['pesticide', msg('Pesticide licence no')], ['seed', msg('Seed licence no')]];
const PHARMACY_FIELDS = [
  ['drug20', msg('Drug licence no (Form 20)')], ['drug21', msg('Drug licence no (Form 21)')], ['pharmacist', msg('Registered pharmacist')],
];

/**
 * The shop's GSTIN and licences, printed on every bill: a fertilizer shop's dealer licences (fertilizer, pesticide,
 * seed), as the Fertilizer Control Order and the Insecticides Rules ask; a pharmacy's drug licences (Form 20 and 21)
 * and its registered pharmacist. The owner's to change (business:write); the API checks it.
 */
export default function LicencesRoute() {
  return <AgriRoute><Licences /></AgriRoute>;
}

function Licences() {
  const t = useT();
  const toast = useToast();
  const router = useRouter();
  const { businessId } = useAuth();
  const { pharmacy } = usePlan();
  const FIELDS = (pharmacy ? PHARMACY_FIELDS : AGRI_FIELDS).map(([k]) => k);
  const { data, error, loading, reload } = useAsync(() => (businessId ? businessesApi.get(businessId) : null), [businessId]);
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!data || form) return;
    const business = data.business ?? data;
    setForm({ gstin: business.gstin ?? '', ...Object.fromEntries(FIELDS.map((k) => [k, business.licences?.[k] ?? ''])) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, form]);

  const set = (key) => (value) => { setForm((f) => ({ ...f, [key]: value })); setErrors((e) => ({ ...e, [key]: undefined })); };

  const { run: save, pending: saving, error: saveError } = useAction(async () => {
    const body = { gstin: form.gstin.trim(), licences: Object.fromEntries(FIELDS.map((k) => [k, form[k].trim()])) };
    const result = updateBusinessSchema.safeParse(body);
    if (!result.success) {
      setErrors(Object.fromEntries(result.error.issues.map((i) => [i.path.at(-1), i.path[0] === 'gstin'
        ? t('Enter a valid 15-character GSTIN')
        : i.path.at(-1) === 'pharmacist' ? t('Use letters in the name')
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
      {(pharmacy ? PHARMACY_FIELDS : AGRI_FIELDS).map(([key, label]) => (key === 'pharmacist' ? (
        <Field key={key} label={t(label)} value={form[key]} onChangeText={set(key)} maxLength={60} autoCapitalize="words"
          error={errors[key]} />
      ) : (
        <Field key={key} label={t(label)} value={form[key]} onChangeText={set(key)} maxLength={40}
          autoCapitalize="characters" autoCorrect={false} error={errors[key]} latin voice={false} />
      )))}
    </Screen>
  );
}
