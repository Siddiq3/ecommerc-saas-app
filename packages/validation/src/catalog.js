import { z } from 'zod';
import { DIETS } from '@storeflick/shared';
import {
  businessName, dateOnly, categoryName, cursor, money, objectId, objectKey, optionLabel, optionalProse,
  pageLimit, productName, queryInt, searchQuery, shortText, sku, tag,
} from './primitives.js';
import { BOOK_UNITS } from './book.js';

/**
 * Catalogue schemas. Every object is `.strict()`: unknown keys are rejected, not dropped.
 */

export const productImageSchema = z
  .object({
    imageKey: objectKey,
    thumbKey: objectKey.optional(),
    alt: shortText(0, 200, 'Alt text').optional(),
    sortOrder: z.number().int().min(0).max(50).default(0),
    width: z.number().int().positive().max(10000).optional(),
    height: z.number().int().positive().max(10000).optional(),
  })
  .strict();

/** Stock in the product's own unit: whole, or in quarters for loose goods sold online by ½ or ¼ kg (see WEB_QTY_STEPS). */
const stockLevel = z
  .number({ invalid_type_error: 'Stock must be a number' })
  .min(0, 'Stock cannot be negative')
  .max(1_000_000)
  .refine((q) => Number.isInteger(q * 4), 'Stock must be whole, or a half or quarter');

export const variantInputSchema = z
  .object({
    variantId: objectId.optional(),
    attributes: z
      .record(optionLabel(40), optionLabel(60))
      .refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= 4, 'Use between 1 and 4 options'),
    sku: sku.optional(),
    price: money,
    mrp: money.optional(),
    stock: stockLevel.default(0),
    imageKey: objectKey.optional(),
    active: z.boolean().default(true),
    sortOrder: z.number().int().min(0).max(200).default(0),
  })
  .strict();

/** GST slabs a price can include. */
export const GST_RATES = Object.freeze([0, 3, 5, 12, 18, 28]);

const productFields = {
  name: productName,
  description: optionalProse(8000, { label: 'Description' }),
  summary: optionalProse(200, { multiline: false, label: 'Summary' }),
  price: money.refine((v) => v > 0, 'Set a price above zero'),
  mrp: money.optional(),
  /**
   * Price level: the rate for a dealer or wholesale customer (a sub-dealer buying 50 bags), billed instead of `price`
   * to customers marked as dealers. Never shown in the online store. Not for products with sizes. null clears it.
   */
  dealerPrice: money.refine((v) => v > 0, 'Set a dealer price above zero').nullable().optional(),
  /**
   * This product's own delivery charge, instead of the store's: 0 delivers it free, an amount is added once per order
   * whatever the quantity, and is not waived by the store's free-delivery threshold. null (or absent) uses the store's.
   */
  deliveryCharge: money.max(1_000_000, 'Delivery charge is at most ₹10,000').nullable().optional(),
  sku: sku.optional(),
  categoryId: objectId.nullable().optional(),
  tags: z.array(tag).max(20).default([]),
  brand: businessName.optional(),
  images: z.array(productImageSchema).max(12).default([]),
  stock: stockLevel.default(0),
  trackInventory: z.boolean().default(true),
  allowBackorder: z.boolean().default(false),
  /** GST on the bill: the rate the price includes, and the HSN code. Only used when the store has a GSTIN. */
  gstRate: z.union(GST_RATES.map((r) => z.literal(r))).optional(),
  hsn: z.string().trim().regex(/^\d{4}(\d{2}){0,2}$/, 'HSN code is 4, 6 or 8 digits').optional().or(z.literal('')),
  lowStockThreshold: z.number().int().min(0).max(10_000).default(5),
  variantOptions: z
    .array(z.object({ name: optionLabel(40), values: z.array(optionLabel(60)).min(1).max(30) }).strict())
    .max(4)
    .default([]),
  variants: z.array(variantInputSchema).max(100).default([]),
  active: z.boolean().default(true),
  featured: z.boolean().default(false),
  isNew: z.boolean().default(false),
  onSale: z.boolean().default(false),
  /** How the product is billed: per piece, or loose per litre, kg or metre (₹300 a litre, sold as ½ litre). */
  unit: z.enum(BOOK_UNITS).optional(),
  /** Restaurants: the dish's food mark on the menu. */
  diet: z.enum(DIETS).optional(),
  /** Restaurants: sold out for this date (India time) only, back on the menu the next day. null clears it. */
  soldOutOn: dateOnly.nullable().optional(),
};

/** MRP below selling price would render a negative discount on the storefront. */
const checkPricing = (data, ctx) => {
  if (data.mrp !== undefined && data.mrp > 0 && data.price !== undefined && data.mrp < data.price) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mrp'], message: 'MRP cannot be lower than the selling price' });
  }
  if (data.dealerPrice && data.price !== undefined && data.dealerPrice > data.price) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dealerPrice'], message: 'Dealer price cannot be more than the selling price' });
  }
  if (Array.isArray(data.variants) && data.variants.length > 0) {
    const seen = new Set();
    data.variants.forEach((v, i) => {
      const fingerprint = JSON.stringify(Object.entries(v.attributes ?? {}).sort());
      if (seen.has(fingerprint)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['variants', i], message: 'Duplicate variant combination' });
      }
      seen.add(fingerprint);
    });
  }
  if (Array.isArray(data.tags) && new Set(data.tags.map((t) => t.toLowerCase())).size !== data.tags.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tags'], message: 'Each tag can only be added once' });
  }
};

export const createProductSchema = z.object(productFields).strict().superRefine(checkPricing);

export const updateProductSchema = z.object(productFields).strict().partial().superRefine(checkPricing);

/**
 * Up to 25 new products in one call (a product import). Each is checked against createProductSchema on its own on
 * the server, so one bad product is reported by itself instead of failing the other 24.
 */
export const batchCreateProductsSchema = z.object({ products: z.array(z.record(z.string(), z.unknown())).min(1).max(25) }).strict();

export const productQuerySchema = z
  .object({
    q: searchQuery,
    categoryId: objectId.optional(),
    active: z.enum(['true', 'false', 'all']).default('all'),
    stock: z.enum(['in', 'low', 'out', 'all']).default('all'),
    sort: z.enum(['newest', 'oldest', 'price_asc', 'price_desc', 'name', 'stock_asc', 'popular']).default('newest'),
    cursor,
    limit: pageLimit(100, 20),
  })
  .strict();

export const updateStockSchema = z
  .object({
    variantId: objectId.nullable().optional(),
    /** `set` replaces the value, `adjust` applies a signed delta via a conditional write. */
    operation: z.enum(['set', 'adjust']).default('set'),
    value: z.number().min(-1_000_000).max(1_000_000).refine((q) => Number.isInteger(q * 4), 'Stock must be whole, or a half or quarter'),
    reason: z.enum(['manual', 'restock', 'damage', 'correction', 'return']).default('manual'),
    note: optionalProse(200, { multiline: false, label: 'Note' }),
  })
  .strict()
  // A stock level is never negative. A negative delta is fine; a negative absolute is not.
  .refine((v) => v.operation === 'adjust' || v.value >= 0, {
    path: ['value'],
    message: 'Stock cannot be set below zero',
  });

export const bulkStockSchema = z
  .object({
    updates: z
      .array(
        z
          .object({
            productId: objectId,
            variantId: objectId.nullable().optional(),
            stock: stockLevel,
          })
          .strict(),
      )
      .min(1)
      .max(200),
  })
  .strict();

export const createCategorySchema = z
  .object({
    name: categoryName,
    description: optionalProse(500, { label: 'Description' }),
    parentId: objectId.nullable().optional(),
    imageKey: objectKey.optional(),
    sortOrder: z.number().int().min(0).max(1000).default(0),
    active: z.boolean().default(true),
  })
  .strict();

export const updateCategorySchema = createCategorySchema.partial();

export const reorderCategoriesSchema = z
  .object({
    order: z
      .array(z.object({ categoryId: objectId, sortOrder: z.number().int().min(0).max(1000) }).strict())
      .min(1)
      .max(200)
      .refine((items) => new Set(items.map((i) => i.categoryId)).size === items.length, 'Each category can appear once'),
  })
  .strict();

export const publicProductQuerySchema = z
  .object({
    q: searchQuery,
    /** A category is addressed on the storefront by its slug. */
    category: z.string().trim().regex(/^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/, 'Unknown category').optional(),
    minPrice: queryInt({ min: 0, max: 100_000_000 }),
    maxPrice: queryInt({ min: 0, max: 100_000_000 }),
    inStock: z.enum(['true', 'false']).optional(),
    tag: z.string().trim().max(30).regex(/^[\p{L}\p{M}\p{N} -]*$/u, 'Unknown tag').optional(),
    sort: z.enum(['newest', 'price_asc', 'price_desc', 'popular', 'discount']).default('newest'),
    cursor,
    limit: pageLimit(48, 24),
  })
  .strict()
  .refine((v) => v.minPrice === undefined || v.maxPrice === undefined || v.minPrice <= v.maxPrice, {
    path: ['maxPrice'],
    message: 'The maximum price must be at least the minimum',
  });
