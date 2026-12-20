import { useState } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatMoney, isRestaurant, istClock, toMajor } from '@storeflick/shared';
import { BOOK_UNITS, GST_RATES, WEB_QTY_STEPS, createCategorySchema, createProductSchema, rupeesText, updateProductSchema, wholeNumberText } from '@storeflick/validation';
import {
  Alert, Body, Button, Caption, Card, Field, Heading, Row, SelectField, Toggle, Touchable,
} from './ui.jsx';
import { Sheet } from './Sheet.jsx';
import { FilterChips } from './Filters.jsx';
import { UNIT_LABELS } from './BillItems.jsx';
import { VoiceButton } from './VoiceButton.jsx';
import { useToast } from './Toast.jsx';
import { parseProductSpeech } from '../lib/voice.js';
import { categories as categoriesApi } from '../api/endpoints.js';
import { toLatinTitle } from '../lib/transliterate.js';
import { VariantEditor, optionsFromVariants, parseValues } from './VariantEditor.jsx';
import { FadeIn } from './motion.jsx';
import { ProductPhotos } from './ProductPhotos.jsx';
import { ScanOnce } from './Scanner.jsx';
import { nextCode } from '../lib/productCache.js';
import { useBook } from '../state/book.jsx';
import { usePlan } from '../state/plan.jsx';
import { visibilityFields } from '../lib/productSettings.js';
import { check, mergeErrors } from '../lib/validation.js';
import { colors, radius, shadow, space, type } from '../theme.js';
import { useT } from '../state/locale.jsx';
import { useAuth } from '../state/auth.jsx';
import { DietPicker } from './DietMark.jsx';

/**
 * The product form, shared by create and edit.
 *
 * Structured as a guided creation flow, not a database form: a live product card sits at
 * the top and updates as the merchant types, so they are always looking at what a customer
 * will see rather than a column of inputs. The fields underneath are grouped into the four
 * decisions a merchant actually makes — what it is, what it costs, how many there are, and
 * whether it is visible — each with its own heading.
 *
 * Every field is validated with the schema the API enforces, and nothing is rewritten to
 * make it pass: "1,299" in the price field is shown back with an explanation, not silently
 * turned into 1299; "abc" in stock is an error, not a stock level of zero.
 *
 * Prices are typed in rupees and converted to integer paise by `rupeesText`, which uses
 * string arithmetic — so 4.35 is 435 paise, not the 434 that `Math.round(4.35 * 100)`
 * gives. Everything below this form is integer paise.
 */

const priceField = rupeesText('Price');
const mrpField = rupeesText('MRP');
const dealerField = rupeesText('Dealer price');
const deliveryField = rupeesText('Delivery charge');
const stockField = wholeNumberText({ label: 'Stock' });
const thresholdField = wholeNumberText({ label: 'Warning level', max: 10_000 });

/** Parses a rupee string to paise for the live preview, or null if not yet valid. */
const previewPaise = (text) => {
  const result = rupeesText().safeParse(text);
  return result.success ? result.data : null;
};

/** A section heading with an optional caption, so each group reads as a deliberate step. */
const FormSection = ({ title, hint, children, delay = 0 }) => (
  <FadeIn delay={delay} style={styles.section}>
    <Heading style={[styles.sectionTitle, !hint && styles.sectionTitleSolo]}>{title}</Heading>
    {hint ? <Caption style={styles.sectionHint}>{hint}</Caption> : null}
    {children}
  </FadeIn>
);

/**
 * The live product card. This is the same shape a customer meets in the storefront grid,
 * so what the merchant builds and what the shopper sees are one thing.
 */
const ProductPreview = ({ name, image, price, mrp, stock, trackInventory, active }) => {
  const t = useT();
  const p = previewPaise(price);
  const m = previewPaise(mrp);
  const off = p && m && m > p ? Math.round((1 - p / m) * 100) : 0;
  const stockNum = Number.parseInt(stock, 10);
  const stockState = !trackInventory
    ? { text: t('Made to order'), color: colors.ink500 }
    : Number.isNaN(stockNum) || stockNum < 0
      ? null
      : stockNum === 0
        ? { text: t('Out of stock'), color: colors.danger }
        : { text: t('{n} in stock', { n: stockNum }), color: colors.success };

  return (
    <View style={styles.preview}>
      <View style={styles.previewImage}>
        {image ? (
          <Image source={{ uri: image }} style={styles.previewImageInner} resizeMode="cover" />
        ) : (
          <Ionicons name="image-outline" size={26} color={colors.ink400} />
        )}
        {!active ? (
          <View style={styles.previewHidden}>
            <Caption style={styles.previewHiddenText}>{t('Hidden')}</Caption>
          </View>
        ) : null}
      </View>
      <View style={{ flex: 1 }}>
        <Body strong numberOfLines={1} style={!name && styles.previewPlaceholder}>
          {name.trim() || t('Product name')}
        </Body>
        <Row gap={space.sm} style={{ marginTop: 4 }}>
          <Body style={styles.previewPrice}>{p != null ? formatMoney(p) : '₹—'}</Body>
          {off > 0 ? <Caption style={styles.previewStrike}>{formatMoney(m)}</Caption> : null}
          {off > 0 ? <Caption style={styles.previewOff}>{t('{n}% off', { n: off })}</Caption> : null}
        </Row>
        {stockState ? (
          <Row gap={6} style={{ marginTop: 6 }}>
            {trackInventory ? <View style={[styles.previewDot, { backgroundColor: stockState.color }]} /> : null}
            <Caption style={{ color: stockState.color }}>{stockState.text}</Caption>
          </Row>
        ) : null}
      </View>
    </View>
  );
};

/** Parses one text field, recording its error under `key`. */
const parseInto = (schema, value, key, errors) => {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  errors[key] = result.error.issues[0].message;
  return undefined;
};
export const ProductForm = ({ businessId, initial, categories = [], onSubmit, submitting, error, submitLabel }) => {
  const { fontScale } = useWindowDimensions();
  const t = useT();
  const toast = useToast();
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [price, setPrice] = useState(initial?.price ? String(toMajor(initial.price)) : '');
  const [mrp, setMrp] = useState(initial?.mrp ? String(toMajor(initial.mrp)) : '');
  // Price level: what a customer marked as a dealer (a sub-dealer, a wholesale buyer) is billed at the counter.
  const [dealerPrice, setDealerPrice] = useState(initial?.dealerPrice ? String(toMajor(initial.dealerPrice)) : '');
  // This product's own delivery charge: 'store' uses the store's (Settings → Delivery), 'free' or 'own' override it.
  const [deliveryMode, setDeliveryMode] = useState(initial?.deliveryCharge == null ? 'store' : initial.deliveryCharge === 0 ? 'free' : 'own');
  const [deliveryCharge, setDeliveryCharge] = useState(initial?.deliveryCharge ? String(toMajor(initial.deliveryCharge)) : '');
  const [sku, setSku] = useState(initial?.sku ?? '');
  const [scanningSku, setScanningSku] = useState(false);
  // A counter-only shop (no website): no photos, visibility or featured.
  const { books } = usePlan();
  const { db: bookDb } = useBook() ?? {};
  const [gstRate, setGstRate] = useState(initial?.gstRate ?? null);
  const [hsn, setHsn] = useState(initial?.hsn ?? '');
  // The company that makes it (IFFCO, Bayer, Coromandel): for a fertilizer shop's company-wise sales report.
  const [brand, setBrand] = useState(initial?.brand ?? '');
  // Per piece, or loose: coconut oil at ₹300 a litre, shirt cloth at ₹150 a metre. The bill then takes ½ litre or 1.6 m.
  const [unit, setUnit] = useState(initial?.unit ?? 'pcs');
  const [stock, setStock] = useState(String(initial?.stock ?? 0));
  const looseStock = Boolean(WEB_QTY_STEPS[unit]);
  const [lowStockThreshold, setLowStockThreshold] = useState(String(initial?.lowStockThreshold ?? 5));
  // A restaurant cooks to order: dishes carry a food mark and "sold out today" instead of a stock count.
  const { business } = useAuth();
  const restaurant = isRestaurant(business);
  const [diet, setDiet] = useState(initial?.diet ?? null);
  const today = istClock().date;
  const [soldOutToday, setSoldOutToday] = useState(initial?.soldOutOn === today);
  const [trackInventory, setTrackInventory] = useState(initial?.trackInventory ?? !restaurant);
  const [active, setActive] = useState(initial?.active ?? true);
  const [featured, setFeatured] = useState(initial?.featured ?? false);
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? null);
  const [errors, setErrors] = useState({});
  const [images, setImages] = useState(initial?.images ?? []);

  // Options come from the product when it has them, and are reconstructed from the variants
  // themselves when it does not — a product created through the API carries the rows but
  // not necessarily the option list that produced them.
  const [hasVariants, setHasVariants] = useState((initial?.variants?.length ?? 0) > 0);
  const [variantOptions, setVariantOptions] = useState(() => {
    const saved = (initial?.variantOptions ?? []).map((option) => ({
      name: option.name,
      values: (option.values ?? []).join(', '),
    }));
    return saved.length ? saved : optionsFromVariants(initial?.variants);
  });
  const [variantRows, setVariantRows] = useState(() =>
    (initial?.variants ?? [])
      .slice()
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((variant) => ({
        variantId: variant.variantId,
        attributes: variant.attributes ?? {},
        price: variant.price != null ? String(toMajor(variant.price)) : '',
        stock: String(variant.stock ?? 0),
        sku: variant.sku,
        active: variant.active ?? true,
        sortOrder: variant.sortOrder ?? 0,
      })));

  const [categorySheet, setCategorySheet] = useState(false);
  // Categories made from this form ("New category" in the picker), until the parent reloads its list.
  const [createdCategories, setCreatedCategories] = useState([]);
  const [newCategory, setNewCategory] = useState('');
  const [newCategoryError, setNewCategoryError] = useState(null);
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [uploading, setUploading] = useState(false);

  const submit = () => {
    const textErrors = {};
    const payload = {
      name,
      price: parseInto(priceField, price, 'price', textErrors),
      trackInventory,
      ...visibilityFields({ books, active, featured }),
      categoryId: categoryId ?? null,
      images: images.map(({ imageKey, sortOrder }) => ({ imageKey, sortOrder })),
    };
    // Optional fields are omitted when blank: an empty MRP means "no strike-through
    // price", which is absence, not a price of zero.
    if (description.trim()) payload.description = description;
    if (sku.trim()) payload.sku = sku;
    // For GST bills (only used when the store has a GSTIN). Blank HSN clears it on an edit.
    if (gstRate !== null) payload.gstRate = gstRate;
    if (hsn.trim() || initial?.hsn) payload.hsn = hsn.trim();
    if (!restaurant && (unit !== 'pcs' || initial?.unit)) payload.unit = unit;
    if (!restaurant && brand.trim()) payload.brand = brand.trim();
    if (mrp.trim()) payload.mrp = parseInto(mrpField, mrp, 'mrp', textErrors);
    // Products with sizes have a price per size, so no single dealer price. Blank clears it on an edit.
    if (!restaurant && !(hasVariants && variantRows.length) && dealerPrice.trim()) {
      payload.dealerPrice = parseInto(dealerField, dealerPrice, 'dealerPrice', textErrors);
    } else if (initial?.dealerPrice) payload.dealerPrice = null;
    if (!books) {
      if (deliveryMode === 'free') payload.deliveryCharge = 0;
      else if (deliveryMode === 'own') {
        payload.deliveryCharge = parseInto(deliveryField, deliveryCharge, 'deliveryCharge', textErrors);
        if (payload.deliveryCharge === 0) textErrors.deliveryCharge = t('Enter a charge above zero, or choose Free delivery');
      } else if (initial?.deliveryCharge != null) payload.deliveryCharge = null;
    }
    if (restaurant) {
      if (!diet) textErrors.diet = t('Choose Veg, Non-veg or Egg');
      else payload.diet = diet;
      payload.trackInventory = false;
      if (soldOutToday) payload.soldOutOn = today;
      else if (initial?.soldOutOn) payload.soldOutOn = null;
    }
    const usingVariants = hasVariants && variantRows.length > 0;

    if (usingVariants) {
      // The API derives the parent stock from the rows, so sending our own would be a second
      // opinion it is going to overrule anyway. `variantOptions` is sent alongside so the
      // storefront can render the pickers in the merchant's order rather than guessing.
      payload.variantOptions = variantOptions
        .filter((option) => option.name.trim() && parseValues(option.values).length)
        .map((option) => ({ name: option.name.trim(), values: parseValues(option.values) }));
      payload.variants = variantRows.map((row, index) => {
        const variant = {
          attributes: row.attributes,
          price: parseInto(priceField, String(row.price ?? ''), `variant.${index}.price`, textErrors),
          stock: parseInto(stockField, String(row.stock ?? ''), `variant.${index}.stock`, textErrors),
          active: row.active !== false,
          sortOrder: index,
        };
        // Only on rows that already exist server-side: sending an id the store never issued
        // is rejected, and omitting it on a new row is how one gets created.
        if (row.variantId) variant.variantId = row.variantId;
        if (row.sku) variant.sku = row.sku;
        return variant;
      });
    } else {
      // Explicitly empty rather than omitted: on an edit this is how a merchant who turned
      // options off gets their variants actually removed.
      payload.variantOptions = [];
      payload.variants = [];
      if (trackInventory && !restaurant) {
        // Loose goods sold online by the ¼ kg or ½ dozen keep stock in quarters (8.5 kg left); the rest in whole pieces.
        if (looseStock) {
          const n = Number(stock.trim());
          if (stock.trim() !== '' && Number.isFinite(n) && n >= 0 && Number.isInteger(n * 4)) payload.stock = n;
          else textErrors.stock = t('Enter stock like 10, 2.5 or 0.25');
        } else payload.stock = parseInto(stockField, stock, 'stock', textErrors);
        payload.lowStockThreshold = parseInto(thresholdField, lowStockThreshold, 'lowStockThreshold', textErrors);
      }
    }

    // The assembled payload goes through the API's own schema, which adds the rules that
    // span fields — an MRP below the price, a duplicate variant.
    const result = check(initial ? updateProductSchema : createProductSchema, payload);
    const combined = { ...result.errors, ...textErrors };
    setErrors(combined);
    if (result.ok && Object.keys(textErrors).length === 0) onSubmit(result.data);
  };

  /** Clears one field's error when it is edited again. */
  const edit = (setter, key) => (value) => {
    setter(value);
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  /** "Red cotton kurti, 499 rupees, 20 pieces" → fills the fields it recognises; all stay editable. */
  const fillFromVoice = (said) => {
    const spoken = parseProductSpeech(said);
    // Parsed in the spoken language (so "రూపాయలు" still means price), then the name kept in English letters.
    if (spoken.name) edit(setName, 'name')(toLatinTitle(spoken.name).slice(0, 140));
    if (spoken.price) edit(setPrice, 'price')(spoken.price);
    if (spoken.mrp) edit(setMrp, 'mrp')(spoken.mrp);
    if (spoken.stock) edit(setStock, 'stock')(spoken.stock);
    if (spoken.price || spoken.mrp || spoken.stock) toast.success(t('Filled from your voice. Check and edit before saving.'));
    else toast.info(t('Only the name was heard. Say the price and stock too, e.g. 499 rupees, 20 pieces.'));
  };

  const fieldErrors = mergeErrors(errors, error);
  const generalError = error && Object.keys(error.fieldErrors ?? {}).length === 0 ? error.message : null;
  const allCategories = [...categories, ...createdCategories.filter((c) => !categories.some((x) => x.categoryId === c.categoryId))];
  const selectedCategory = allCategories.find((c) => c.categoryId === categoryId);

  /** Creates a category without leaving the product, and picks it. */
  const addCategory = async () => {
    const result = check(createCategorySchema, { name: newCategory.trim() });
    if (!result.ok) { setNewCategoryError(result.errors.name ?? Object.values(result.errors)[0]); return; }
    setCreatingCategory(true);
    setNewCategoryError(null);
    try {
      const category = await categoriesApi.create(businessId, result.data);
      setCreatedCategories((prev) => [...prev, category]);
      setCategoryId(category.categoryId);
      setNewCategory('');
      setCategorySheet(false);
      toast.success(t('Category "{name}" added', { name: category.name }));
    } catch (err) {
      setNewCategoryError(err?.message ?? t('Could not add the category. Please try again.'));
    } finally {
      setCreatingCategory(false);
    }
  };

  const heroImage = images[0]?.publicUrl ?? images[0]?.url ?? null;

  // Only the rows that parse; a half-typed number reads as nothing rather than as NaN.
  const variantStockTotal = variantRows.reduce((sum, row) => {
    const value = Number.parseInt(row.stock, 10);
    return sum + (Number.isNaN(value) ? 0 : value);
  }, 0);

  return (
    <>
      {books ? null : (
        <ProductPhotos
          businessId={businessId}
          productId={initial?.productId}
          images={images}
          onChange={setImages}
          onBusyChange={setUploading}
        />
      )}

      <FormSection title={t('Details')} delay={40}>
        <VoiceButton
          label={t('Speak product details')}
          hint={t('Say the name, price and stock, e.g. "Red cotton kurti, 499 rupees, 20 pieces".')}
          onText={fillFromVoice}
        />
        <Field latin
          label={t('Product name')}
          value={name}
          onChangeText={edit(setName, 'name')}
          placeholder={t('Product name')}
          autoCapitalize="sentences"
          maxLength={140}
          error={fieldErrors.name}
        />

        {restaurant ? (
          <>
            <DietPicker value={diet} onChange={(value) => { setDiet(value); if (errors.diet) setErrors((e) => ({ ...e, diet: undefined })); }} />
            {fieldErrors.diet ? <Caption style={{ color: colors.danger, marginTop: -space.sm, marginBottom: space.md }}>{fieldErrors.diet}</Caption> : null}
          </>
        ) : null}
        <SelectField
          label={restaurant ? t('Menu section') : t('Category')}
          value={selectedCategory?.name}
          placeholder={t('No category')}
          onPress={() => setCategorySheet(true)}
        />

        <Field latin
          label={t('Description')}
          value={description}
          onChangeText={edit(setDescription, 'description')}
          maxLength={8000}
          placeholder={t('Enter a product description')}
          multiline
          numberOfLines={4}
          style={styles.textarea}
          containerStyle={{ marginBottom: 0 }}
          error={fieldErrors.description}
        />
      </FormSection>

      {/* How it looks in the online store: nothing to preview without one. */}
      {books ? null : (
        <ProductPreview
          name={name} image={heroImage} price={price} mrp={mrp}
          stock={stock} trackInventory={trackInventory} active={active}
        />
      )}

      <FormSection title={t('Price')} delay={80}>
        {/* Side by side when both fit at the reader's text size; stacked on a narrow phone with large text. The
            placeholder is "0", like every money field in the bill book: "Enter price" (longer still in Hindi or Tamil)
            could not fit beside ₹ and the mic on a small phone and showed as "Enter pri". The label names the field. */}
        <Row gap={space.md} align="flex-start" style={{ flexWrap: 'wrap', rowGap: space.md }}>
          <Field
            label={t('Selling price')}
            value={price}
            onChangeText={edit(setPrice, 'price')}
            placeholder="0"
            keyboardType="decimal-pad"
            prefix="₹"
            containerStyle={{ flexGrow: 1, flexBasis: 130 * fontScale, marginBottom: 0 }}
            error={fieldErrors.price}
          />
          {restaurant ? null : (<Field
            label={t('MRP')}
            value={mrp}
            onChangeText={edit(setMrp, 'mrp')}
            placeholder="0"
            keyboardType="decimal-pad"
            prefix="₹"
            containerStyle={{ flexGrow: 1, flexBasis: 130 * fontScale, marginBottom: 0 }}
            hint={t('Struck through')}
            error={fieldErrors.mrp}
          />)}
        </Row>
        {restaurant || hasVariants ? null : (
          <Field
            label={t('Dealer price (optional)')}
            value={dealerPrice}
            onChangeText={edit(setDealerPrice, 'dealerPrice')}
            placeholder="0"
            keyboardType="decimal-pad"
            prefix="₹"
            containerStyle={{ marginTop: space.lg, marginBottom: 0 }}
            hint={t('Billed to customers you mark as dealers. Not shown online.')}
            error={fieldErrors.dealerPrice}
          />
        )}
        {restaurant ? null : (
          <>
            <Caption style={{ marginTop: space.lg, marginBottom: space.xs }}>{t('Sold by')}</Caption>
            <FilterChips options={BOOK_UNITS.map((u) => ({ value: u, label: UNIT_LABELS[u] }))} value={unit} onChange={setUnit} />
            <Caption style={{ marginTop: space.xs, color: colors.ink500 }}>
              {t('Pieces, or loose by litre, kg or metre. At billing, pick ½ or ¼ and the total is worked out.')}
            </Caption>
            <Field
              label={t('Company / brand (optional)')}
              value={brand}
              onChangeText={edit(setBrand, 'brand')}
              placeholder="IFFCO"
              maxLength={80}
              containerStyle={{ marginTop: space.lg, marginBottom: 0 }}
              hint={t('For company-wise sales reports.')}
              error={fieldErrors.brand}
            />
          </>
        )}
      </FormSection>

      <FormSection
        title={t('Options')}
        hint={t('For products that come in sizes, colours or flavours.')}
        delay={110}
      >
        <Card style={styles.card}>
          <Toggle
            label={t('This product has options')}
            hint={t('Each combination gets its own price and stock.')}
            value={hasVariants}
            onChange={(next) => {
              setHasVariants(next);
              // Turning it on with nothing defined yet opens on one empty option, so the
              // merchant lands on something to fill in rather than a bare toggle.
              if (next && variantOptions.length === 0) setVariantOptions([{ name: '', values: '' }]);
            }}
          />
        </Card>

        {hasVariants ? (
          <View style={{ marginTop: space.lg }}>
            <VariantEditor
              options={variantOptions}
              rows={variantRows}
              onChangeOptions={setVariantOptions}
              onChangeRows={setVariantRows}
              errors={fieldErrors}
              basePrice={price}
            />
          </View>
        ) : null}
      </FormSection>

      {restaurant ? (
        <FormSection title={t('Availability')} delay={120}>
          <Card style={styles.card}>
            <Toggle
              label={t('Sold out today')}
              hint={t('Customers see it greyed out. It comes back on the menu tomorrow by itself.')}
              value={soldOutToday}
              onChange={setSoldOutToday}
            />
          </Card>
        </FormSection>
      ) : (
      <FormSection title={t('Inventory')} delay={120}>
        {/* With options on, stock lives on each combination and the total is the API's to
            work out — showing a second stock box here would invite a number that loses. */}
        {hasVariants && variantRows.length ? (
          <Card style={styles.card}>
            <Row gap={space.sm}>
              <Ionicons name="layers-outline" size={18} color={colors.ink500} />
              <Body muted style={{ flex: 1 }}>
                {t(variantRows.length === 1
                  ? 'Stock is counted per option above — {total} in stock across {n} combination.'
                  : 'Stock is counted per option above — {total} in stock across {n} combinations.',
                { total: variantStockTotal, n: variantRows.length })}
              </Body>
            </Row>
          </Card>
        ) : (
        <Card style={styles.card}>
          <Toggle
            label={t('Track stock')}
            hint={t('Turn off for made-to-order items.')}
            value={trackInventory}
            onChange={setTrackInventory}
          />
          {trackInventory ? (
            <Row gap={space.md} align="flex-start" style={{ marginTop: space.md }}>
              <Field
                label={t('In stock')}
                placeholder={t('Enter quantity')}
                value={stock}
                onChangeText={edit(setStock, 'stock')}
                keyboardType={looseStock ? 'decimal-pad' : 'number-pad'}
                containerStyle={{ flex: 1, marginBottom: 0 }}
                error={fieldErrors.stock}
              />
              <Field
                label={t('Warn me at')}
                placeholder={t('Enter quantity')}
                value={lowStockThreshold}
                onChangeText={edit(setLowStockThreshold, 'lowStockThreshold')}
                keyboardType="number-pad"
                containerStyle={{ flex: 1, marginBottom: 0 }}
                error={fieldErrors.lowStockThreshold}
              />
            </Row>
          ) : null}
        </Card>
        )}

        {/* The item code: typed or scanned at the counter to bill this product. Left empty, one is made on save. */}
        <Field latin voice={false}
          label={t('Item code (SKU)')}
          value={sku}
          onChangeText={edit(setSku, 'sku')}
          maxLength={64}
          placeholder={t('Made for you when you save')}
          autoCapitalize="characters"
          autoCorrect={false}
          containerStyle={{ marginTop: space.lg, marginBottom: 0 }}
          error={fieldErrors.sku}
          right={(
            <Touchable onPress={() => setScanningSku(true)} accessibilityLabel={t('Scan the barcode')} hitSlop={8} scaleTo={0.92}>
              <Ionicons name="barcode-outline" size={24} color={colors.accent700} />
            </Touchable>
          )}
        />
        <Row gap={space.sm} style={{ marginTop: space.sm }}>
          <Caption style={{ flex: 1, color: colors.ink500 }}>{t('Scan the barcode of a branded item, or make a short code.')}</Caption>
          <Button title={t('Generate')} variant="secondary" size="sm" full={false} disabled={!name.trim()}
            onPress={() => nextCode(bookDb, name).then((code) => edit(setSku, 'sku')(code)).catch(() => undefined)} />
        </Row>
        <ScanOnce visible={scanningSku} onClose={() => setScanningSku(false)}
          onCode={(code) => { edit(setSku, 'sku')(code); setScanningSku(false); }} />

        <Caption style={{ marginTop: space.lg, marginBottom: space.xs }}>{t('GST rate (included in price)')}</Caption>
        <FilterChips
          options={[{ value: 'none', label: t('Not set') }, ...GST_RATES.map((r) => ({ value: String(r), label: `${r}%` }))]}
          value={gstRate === null ? 'none' : String(gstRate)}
          onChange={(v) => setGstRate(v === 'none' ? null : Number(v))}
        />
        <Field
          label={t('HSN code')}
          value={hsn}
          onChangeText={edit(setHsn, 'hsn')}
          keyboardType="number-pad"
          maxLength={8}
          placeholder={t('Optional')}
          hint={t('Only needed for GST bills. 4, 6 or 8 digits.')}
          containerStyle={{ marginTop: space.md, marginBottom: 0 }}
          error={fieldErrors.hsn}
        />
      </FormSection>
      )}

      {books ? null : (
      <FormSection title={t('Delivery charge')} delay={140}>
        <Card style={styles.card}>
          <FilterChips
            options={[
              { value: 'store', label: t('Store charge') },
              { value: 'free', label: t('Free delivery') },
              { value: 'own', label: t('Own charge') },
            ]}
            value={deliveryMode}
            onChange={setDeliveryMode}
          />
          {deliveryMode === 'own' ? (
            <Field
              label={t('Delivery charge for this product')}
              value={deliveryCharge}
              onChangeText={edit(setDeliveryCharge, 'deliveryCharge')}
              placeholder="50"
              keyboardType="decimal-pad"
              prefix="₹"
              containerStyle={{ marginTop: space.md, marginBottom: 0 }}
              error={fieldErrors.deliveryCharge}
            />
          ) : null}
          <Caption style={{ marginTop: space.sm, color: colors.ink500 }}>
            {deliveryMode === 'store'
              ? t('Uses the delivery charge in Settings → Delivery.')
              : deliveryMode === 'free'
                ? t('No delivery charge for this product. Other products in the order still pay theirs.')
                : t('Added once per order, however many are bought. Charged even above your free-delivery amount.')}
          </Caption>
        </Card>
      </FormSection>
      )}

      {books ? null : (
      <FormSection title={t('Visibility')} delay={160}>
        <Card style={styles.card}>
          <Toggle label={t('Visible in store')} hint={t('Turn off to hide without deleting.')} value={active} onChange={setActive} />
          <View style={styles.cardDivider} />
          <Toggle label={t('Feature on the home page')} hint={t('Highlights it at the top of your storefront.')} value={featured} onChange={setFeatured} />
        </Card>
      </FormSection>
      )}

      {/* Next to the button that was just pressed: at the top of a long form, a failed save
          (offline, a server error) or a rejected field above would go unseen. */}
      <Alert message={generalError} />
      {!generalError && Object.values(fieldErrors).some(Boolean) ? (
        <Caption style={styles.fixHint}>{t('Check the highlighted fields above.')}</Caption>
      ) : null}
      <Button title={submitLabel} size="lg" loading={submitting} disabled={uploading} onPress={submit} style={{ marginTop: space.sm }} />

      <Sheet visible={categorySheet} onClose={() => setCategorySheet(false)} title={t('Category')}>
        <Row gap={space.sm} align="flex-start">
          <Field
            latin
            label={t('New category')}
            value={newCategory}
            onChangeText={(v) => { setNewCategory(v); if (newCategoryError) setNewCategoryError(null); }}
            placeholder={t('e.g. Sarees')}
            maxLength={60}
            autoCapitalize="words"
            returnKeyType="done"
            onSubmitEditing={addCategory}
            error={newCategoryError}
            containerStyle={{ flex: 1, marginBottom: space.sm }}
          />
          <Button title={t('Add')} full={false} loading={creatingCategory} disabled={!newCategory.trim()} onPress={addCategory} style={{ marginTop: 26 }} />
        </Row>
        {allCategories.length === 0 ? (
          <Caption style={{ marginBottom: space.sm }}>{t('No categories yet. Type a name above and tap Add.')}</Caption>
        ) : null}
        <Touchable onPress={() => { setCategoryId(null); setCategorySheet(false); }} style={styles.sheetRow}>
          <Body style={{ flex: 1 }}>{t('No category')}</Body>
          {categoryId === null ? <Ionicons name="checkmark" size={20} color={colors.accent600} /> : null}
        </Touchable>
        {allCategories.map((category) => (
          <Touchable
            key={category.categoryId}
            onPress={() => { setCategoryId(category.categoryId); setCategorySheet(false); }}
            style={styles.sheetRow}
          >
            <Body style={{ flex: 1 }}>{category.name}</Body>
            {categoryId === category.categoryId ? (
              <Ionicons name="checkmark" size={20} color={colors.accent600} />
            ) : null}
          </Touchable>
        ))}
      </Sheet>
    </>
  );
};

const styles = StyleSheet.create({
  fixHint: { color: colors.danger, textAlign: 'center', marginTop: space.sm },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    marginBottom: space.xl,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    ...shadow.card,
  },
  previewImage: {
    width: 64,
    height: 64,
    borderRadius: radius.md,
    backgroundColor: colors.sunken,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  previewImageInner: { width: '100%', height: '100%' },
  previewHidden: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(16,16,20,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewHiddenText: { color: '#ffffff', fontSize: 10 },
  previewPlaceholder: { color: colors.ink400 },
  previewPrice: { ...type.money, color: colors.ink900 },
  previewStrike: { textDecorationLine: 'line-through', color: colors.ink400 },
  previewOff: { color: colors.success },
  previewDot: { width: 7, height: 7, borderRadius: 4 },

  section: { marginBottom: space.xl },
  sectionTitle: { fontSize: 16, marginBottom: space.xs },
  /** With no hint beneath, the first label needs the gap the hint would have left. */
  sectionTitleSolo: { marginBottom: space.md },
  sectionHint: { marginBottom: space.md },

  textarea: { minHeight: 96, textAlignVertical: 'top', paddingTop: space.md },
  card: {},
  cardDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginVertical: space.xs },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    minHeight: 48,
  },
});
