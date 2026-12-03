import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { createUploadTask, FileSystemUploadType, getInfoAsync } from 'expo-file-system/legacy';
import { Redirect } from 'expo-router';
import { Screen } from '../../src/components/Screen.jsx';
import { Alert, Body, Button, Caption, Card, Field, Heading, Loading, Toggle } from '../../src/components/ui.jsx';
import { PartyPicker } from '../../src/components/book.jsx';
import { FilterChips } from '../../src/components/Filters.jsx';
import { categories, purchases } from '../../src/api/endpoints.js';
import { useAuth } from '../../src/state/auth.jsx';
import { usePlan } from '../../src/state/plan.jsx';
import { useBook } from '../../src/state/book.jsx';
import { pickImage, takePhoto } from '../../src/lib/upload.js';
import { space } from '../../src/theme.js';

const invoiceFields = {
  supplier: 'Supplier',
  gstin: 'Supplier GSTIN',
  number: 'Invoice number',
  date: 'Invoice date (YYYY-MM-DD)',
  total: 'Invoice total (₹)',
  taxable: 'Taxable amount (₹)',
  cgst: 'CGST (₹)',
  sgst: 'SGST (₹)',
  igst: 'IGST (₹)',
  discount: 'Invoice discount (₹)',
  charges: 'Other charges (₹)',
};
const lineFields = {
  name: 'Product name',
  sku: 'SKU or barcode',
  unit: 'Stock unit',
  quantity: 'Incoming quantity',
  purchasePrice: 'Unit purchase price incl. tax (₹)',
  lineTotal: 'Printed line total (₹)',
  batch: 'Batch number',
  mfg: 'Manufacture month (YYYY-MM)',
  expiry: 'Expiry month (YYYY-MM)',
  hsn: 'HSN',
  gstRate: 'GST (%)',
  discount: 'Printed discount (₹)',
  sellingPrice: 'Selling price (₹)',
};
const numbers = new Set([
  'total',
  'taxable',
  'cgst',
  'sgst',
  'igst',
  'discount',
  'charges',
  'quantity',
  'purchasePrice',
  'lineTotal',
  'gstRate',
  'sellingPrice',
]);
function clean(key, v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  if (!numbers.has(key)) return typeof v === 'string' ? v.trim() : v;
  if (!/^\d+(?:\.\d+)?$/.test(String(v).trim())) throw Error('Check ' + (lineFields[key] ?? invoiceFields[key]));
  return Number(v);
}
function Fields({ labels, data, onChange, disabled, review }) {
  return Object.entries(labels).map(([key, label]) => (
    <Field
      key={key}
      label={review && ['name', 'quantity', 'purchasePrice', 'unit'].includes(key) ? label + ' · verify' : label}
      value={String(data[key] ?? '')}
      editable={!disabled}
      voice={false}
      autoCorrect={false}
      keyboardType={numbers.has(key) ? 'decimal-pad' : 'default'}
      onChangeText={(v) => onChange(key, v)}
    />
  ));
}
const methods = ['basic', 'expense', 'tables', 'ai'];
const gap = { gap: space.sm };
export default function SmartStock() {
  const { business, businessId } = useAuth();
  const { status, loading } = usePlan();
  if (loading && !status) return <Loading />;
  if (!status?.features?.smartStock || business?.role !== 'owner') return <Redirect href="/(tabs)/products" />;
  return <Workspace key={businessId} b={businessId} />;
}
function Workspace({ b }) {
  const { syncNow } = useBook();
  const [draft, setDraft] = useState(null),
    [history, setHistory] = useState([]),
    [cursor, setCursor] = useState(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [progress, setProgress] = useState(null);
  const [expanded, expand] = useState(null),
    [search, setSearch] = useState(''),
    [matches, setMatches] = useState([]);
  const [cats, setCats] = useState([]),
    [picking, setPicking] = useState(false),
    [dirty, setDirty] = useState(false);
  const active = useRef(true),
    lock = useRef(false);
  const accept = (d) => {
    if (active.current) {
      setDraft(d);
      setDirty(false);
    }
    return d;
  };
  const run = useCallback(async (fn) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      if (active.current) setError(e.message || 'Please try again.');
    } finally {
      lock.current = false;
      if (active.current) {
        setBusy(false);
        setProgress(null);
      }
    }
  }, []);
  const loadHistory = useCallback(
    async (after) => {
      const h = await purchases.history(b, after);
      if (active.current) {
        setHistory((prev) => (after ? [...prev, ...h.items] : h.items));
        setCursor(h.cursor);
      }
    },
    [b],
  );
  useEffect(() => {
    active.current = true;
    run(async () => {
      await loadHistory();
      const c = await categories.list(b);
      if (active.current) setCats(c.items ?? []);
    });
    return () => {
      active.current = false;
    };
  }, [b, loadHistory, run]);
  const process = async (id, method) => {
    let next = accept(await purchases.process(b, id, method));
    for (
      let i = 0;
      i < 25 && active.current && ['processing', 'starting', 'ai-running'].includes(next.status);
      i++
    ) {
      await new Promise((r) => setTimeout(r, 2200));
      if (active.current) next = accept(await purchases.process(b, id, 'basic'));
    }
  };
  const upload = async (source) => {
    let asset;
    if (source === 'pdf') {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      asset = result.canceled ? null : result.assets[0];
    } else
      asset =
        source === 'camera'
          ? await takePhoto({ allowsEditing: false })
          : await pickImage({ allowsEditing: false, aspect: null });
    if (!asset) return;
    const info = await getInfoAsync(asset.uri);
    const mime =
      source === 'pdf'
        ? 'application/pdf'
        : (asset.mimeType ?? (/\.png$/i.test(asset.uri) ? 'image/png' : 'image/jpeg'));
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(mime)) throw Error('Choose a JPEG, PNG or PDF.');
    const bytes = info.size ?? asset.fileSize ?? asset.size;
    const { id, upload: target } = await purchases.upload(b, { mime, bytes });
    setProgress(0);
    const job = createUploadTask(
      target.url,
      asset.uri,
      {
        httpMethod: 'PUT',
        uploadType: FileSystemUploadType.BINARY_CONTENT,
        headers: { ...target.headers, 'Content-Length': String(bytes) },
      },
      (e) => {
        if (active.current) setProgress(Math.round((100 * e.totalBytesSent) / bytes));
      },
    );
    const response = await job.uploadAsync();
    if (!response || response.status < 200 || response.status >= 300)
      throw Error('Upload interrupted. Select the bill again.');
    setProgress(null);
    await process(id, 'basic');
  };
  const update = (patch) => {
    setDirty(true);
    setDraft((prev) => ({ ...prev, ...patch }));
  };
  const lineChange = (id, patch) =>
    update({ items: draft.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  const save = async () => {
    if (!dirty) return draft;
    const data = {
      version: draft.version,
      items: draft.items
        .filter((i) => !i.posted)
        .map((i) => ({
          id: i.id,
          changes: {
            ...Object.fromEntries(Object.keys(lineFields).map((k) => [k, clean(k, i[k])])),
            productId: i.productId ?? null,
            variantId: i.variantId ?? null,
            decision: i.decision,
            categoryId: i.categoryId ?? null,
            excluded: !!i.excluded,
          },
        })),
    };
    if (!draft.entries.length) {
      data.invoice = Object.fromEntries(Object.keys(invoiceFields).map((k) => [k, clean(k, draft.invoice[k])]));
      if (draft.mode) data.mode = draft.mode;
      data.partyId = draft.partyId ?? null;
    }
    return accept(await purchases.edit(b, draft.id, data));
  };
  const confirm = async (itemId) => {
    let d = await save();
    do {
      d = accept(await purchases.confirm(b, d.id, d.version, itemId));
    } while (active.current && !itemId && d.status === 'partial' && d.items.some((i) => !i.excluded && !i.posted));
    await syncNow();
  };
  const open = (id) =>
    run(async () => {
      accept(await purchases.get(b, id));
      expand(null);
      setMatches([]);
    });
  const action = (title, fn, variant = 'secondary') => (
    <Button key={title} title={title} variant={variant} disabled={busy} onPress={() => run(fn)} />
  );
  if (!draft)
    return (
      <Screen contentStyle={gap}>
        <Alert message={error} />
        {action('Scan with camera', () => upload('camera'), 'primary')}
        {action('Choose bill photo', () => upload('gallery'))}
        {action('Choose PDF', () => upload('pdf'))}
        {busy ? <Caption>{progress !== null ? 'Uploading ' + progress + '%' : 'Loading bill…'}</Caption> : null}
        <Heading>Purchase history</Heading>
        {history.map((d) => (
          <Button
            key={d.id}
            variant="ghost"
            title={(d.supplier || d.createdAt.slice(0, 10)) + ' · ' + (d.number || 'Bill') + ' · ' + d.status}
            onPress={() => open(d.id)}
          />
        ))}
        {cursor ? action('Load more', () => loadHistory(cursor)) : null}
      </Screen>
    );
  const reviewing = ['review', 'failed', 'partial', 'complete'].includes(draft.status);
  const frozen = busy || draft.status === 'complete',
    headerLocked = frozen || draft.entries.length > 0;
  return (
    <Screen contentStyle={gap}>
      <Alert message={error || draft.message} />
      <Body strong>
        {draft.status === 'complete'
          ? 'Purchase posted'
          : draft.status === 'processing'
            ? 'Reading supplier bill…'
            : 'Purchase · ' + draft.status}
      </Body>
      {action('View original bill', async () => {
        const { url } = await purchases.original(b, draft.id);
        await Linking.openURL(url);
      })}
      {!reviewing || draft.status === 'failed'
        ? action('Check or retry OCR', () => process(draft.id, 'basic'))
        : null}
      {reviewing ? (
        <View style={gap}>
          {draft.uncertain && !dirty && !draft.edited && !draft.entries.length ? (
            <Card>
              <Caption>
                Check uncertain fields against the original. Optional enhanced extraction incurs another processing
                charge.
              </Caption>
              {methods
                .slice(1)
                .filter(
                  (m) =>
                    (m !== 'expense' || draft.expenseAvailable) &&
                    !draft.runs.some((r) => r.method === m) &&
                    (m !== 'ai' || draft.aiAvailable),
                )
                .map((m) =>
                  action(
                    m === 'ai' ? 'Read handwriting with AI' : m === 'tables' ? 'Read as table' : 'Read as invoice',
                    () => process(draft.id, m),
                  ),
                )}
            </Card>
          ) : null}
          <Fields
            labels={invoiceFields}
            data={draft.invoice}
            disabled={headerLocked}
            onChange={(k, v) => update({ invoice: { ...draft.invoice, [k]: v } })}
          />
          <Body strong>Paid by</Body>
          <FilterChips
            options={['cash', 'upi', 'credit'].map((value) => ({ value, label: value.toUpperCase() }))}
            value={draft.mode}
            onChange={(mode) => {
              if (!headerLocked) update({ mode, partyId: null });
            }}
          />
          {draft.mode === 'credit'
            ? action(draft.partyId ? 'Supplier khata selected' : 'Choose supplier khata', async () => {
                if (!headerLocked) setPicking(true);
              })
            : null}
          {draft.items.map((i) => (
            <Card key={i.id} style={gap}>
              <Body strong>
                {i.id}. {i.name || 'Unnamed item'} · {i.posted ? 'Posted' : i.excluded ? 'Excluded' : i.match}
              </Body>
              <Caption>
                {i.quantity ?? '?'} {i.unit ?? ''} × ₹{i.purchasePrice ?? '?'}
                {i.page ? ' · Page ' + i.page : ''}
                {i.confidence != null ? ' · OCR ' + Math.round(i.confidence) + '%' : ''}
              </Caption>
              {i.productId &&
              i.candidates?.some((p) => p.productId === i.productId && p.variantId === i.variantId) ? (
                <Caption>
                  Stock before purchase:{' '}
                  {i.candidates.find((p) => p.productId === i.productId && p.variantId === i.variantId).stock} ·
                  Incoming: {i.quantity ?? '?'}
                </Caption>
              ) : null}
              {!i.posted &&
              (i.confidence == null || i.confidence < 85 || !i.quantity || i.purchasePrice == null) ? (
                <Alert tone="warning" message="Verify this line against the original bill." />
              ) : null}
              {!i.posted ? (
                <Button
                  title={expanded === i.id ? 'Close line' : 'Review line'}
                  variant="ghost"
                  onPress={() => {
                    expand(expanded === i.id ? null : i.id);
                    setSearch('');
                    setMatches([]);
                  }}
                />
              ) : null}
              {expanded === i.id && !i.posted ? (
                <View style={gap}>
                  <Fields
                    labels={lineFields}
                    review={i.confidence == null || i.confidence < 85}
                    data={i}
                    disabled={busy}
                    onChange={(k, v) =>
                      lineChange(i.id, {
                        [k]: v,
                        ...(['name', 'sku'].includes(k)
                          ? { decision: 'pending', productId: null, variantId: null, match: 'Review match' }
                          : {}),
                      })
                    }
                  />
                  <Toggle
                    label="Exclude this line"
                    value={!!i.excluded}
                    onChange={(excluded) => lineChange(i.id, { excluded })}
                  />
                  <Field label="Find catalogue product or variant" value={search} onChangeText={setSearch} />
                  {action('Search catalogue', async () => setMatches((await purchases.search(b, search)).items))}
                  {(matches.length ? matches : (i.candidates ?? [])).map((p) =>
                    action(
                      p.name + ' · ' + p.stock + ' ' + p.unit + ' in stock' + (p.sku ? ' · ' + p.sku : ''),
                      async () => {
                        lineChange(i.id, {
                          candidates: [p],
                          decision: 'existing',
                          productId: p.productId,
                          variantId: p.variantId ?? null,
                          match: 'Existing',
                        });
                      },
                    ),
                  )}
                  <Button
                    title={i.decision === 'create' ? 'New product approved' : 'Approve new product'}
                    variant="secondary"
                    onPress={() =>
                      lineChange(i.id, { decision: 'create', productId: null, variantId: null, match: 'New' })
                    }
                  />
                  {i.decision === 'create' && cats.length ? (
                    <FilterChips
                      options={cats.map((c) => ({ value: c.categoryId, label: c.name }))}
                      value={i.categoryId}
                      onChange={(categoryId) => lineChange(i.id, { categoryId })}
                    />
                  ) : null}
                  <Caption>
                    {i.decision === 'existing'
                      ? 'Existing product approved'
                      : i.decision === 'create'
                        ? 'New product will be created on confirmation'
                        : 'Choose a match or approve a new product'}
                  </Caption>
                  {action('Confirm this line', () => confirm(i.id))}
                </View>
              ) : null}
            </Card>
          ))}
          {!frozen && draft.items.length < 50 ? (
            <Button
              title="Add missing line"
              variant="secondary"
              onPress={() => {
                const id = String(draft.items.length + 1);
                update({ items: [...draft.items, { id, match: 'New', decision: 'pending', candidates: [] }] });
                expand(id);
                setMatches([]);
              }}
            />
          ) : null}
          {!frozen ? action('Save corrections', save) : null}
          {!frozen ? action('Confirm all reviewed lines', () => confirm(null), 'primary') : null}
        </View>
      ) : null}
      {action('Purchase history', async () => {
        if (dirty) await save();
        await loadHistory();
        accept(null);
      })}
      <PartyPicker
        type="supplier"
        visible={picking}
        onClose={() => setPicking(false)}
        onPick={(p) => {
          update({ partyId: p.partyId });
          setPicking(false);
        }}
      />
    </Screen>
  );
}
