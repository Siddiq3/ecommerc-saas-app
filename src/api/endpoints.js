import { api, qs } from './client.js';

/**
 * Every backend call the app makes, in one file.
 *
 * Screens never build URLs. When a route changes, it changes here and nowhere else, and
 * it stays obvious at a glance exactly how much of the API this app touches — which is
 * what lets us assert that none of it is a payment endpoint.
 */

/** A fresh key per user-initiated write, so a double tap cannot duplicate the effect. */
const idempotencyKey = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 8)}`;

const withKey = () => ({ headers: { 'X-Idempotency-Key': idempotencyKey() } });

/* ───────────── App ───────────── */

/** Which app versions the stores have: the update card and the "Update required" screen (AppUpdate). */
export const appInfo = {
  version: () => api.get('/public/app-version', { auth: false }),
};

/* ───────────── Auth ───────────── */

export const auth = {
  signup: (input) => api.post('/auth/signup', input, { auth: false }),
  emailAvailable: (email) => api.get(`/auth/email-available${qs({ email })}`, { auth: false }),
  login: (input) => api.post('/auth/login', input, { auth: false }),
  requestOtp: (email, purpose) => api.post('/auth/otp/request', { email, purpose }, { auth: false }),
  verifyOtp: (input) => api.post('/auth/otp/verify', input, { auth: false }),
  forgotPassword: (email) => api.post('/auth/forgot-password', { email }, { auth: false }),
  resetPassword: (input) => api.post('/auth/reset-password', input, { auth: false }),
  me: () => api.get('/auth/me'),
  // Optional, after sign-up: a code to the signed-in owner's own address.
  requestEmailVerification: () => api.post('/auth/me/email-verification', {}),
  confirmEmailVerification: (code) => api.post('/auth/me/email-verification/confirm', { code }),
  updateProfile: (input) => api.patch('/auth/me', input),
  changePassword: (input) => api.post('/auth/me/change-password', input),
  sessions: () => api.get('/auth/sessions'),
  revokeSession: (sessionId) => api.del(`/auth/sessions/${sessionId}`),
  revokeAllSessions: () => api.post('/auth/sessions/revoke-all', {}),
  /**
   * Revokes the session the access token belongs to. It takes no body: the server
   * identifies the session from the token, and sending the refresh token here would put a
   * long-lived secret on the wire for no reason.
   */
  logout: () => api.post('/auth/logout', {}),
  /** Tied to this login session server-side, so logout alone stops pushes to this phone. */
  registerPushToken: (input) => api.put('/auth/me/push-token', input),
};

/* ───────────── Store ───────────── */

export const businesses = {
  list: () => api.get('/businesses'),
  /** The full store record, with `description` and `contact`, which `/auth/me` does not carry. */
  get: (businessId) => api.get(`/businesses/${businessId}`),
  create: (input) => api.post('/businesses', input),
  /** Replaces `contact` wholesale — send every contact field, not just the changed one. */
  update: (businessId, input) => api.patch(`/businesses/${businessId}`, input),
  /** Makes the storefront publicly reachable; refused with a list of what is still missing. */
  publish: (businessId) => api.post(`/businesses/${businessId}/publish`, {}),
  /** Takes the storefront offline again; nothing is deleted. */
  unpublish: (businessId) => api.post(`/businesses/${businessId}/unpublish`, {}),
  /** 'books' turns the online store off (khata, bills and expenses stay, free); 'store' turns it back on. */
  setUsage: (businessId, usage) => api.post(`/businesses/${businessId}/usage`, { usage }),
  slugAvailable: (slug) => api.get(`/businesses/slug-available${qs({ slug })}`),
  /**
   * Deletes the store and everything in it, permanently. The slug is sent back so the
   * server can refuse a request aimed at a store other than the one on screen.
   */
  remove: (businessId, slug) => api.del(`/businesses/${businessId}`, { body: { slug, confirm: true } }),
};

/* ───────────── The account itself ───────────── */

/**
 * Deleting the signed-in account, immediately and permanently. The server deletes the
 * account the access token belongs to — nothing here names one — and `confirm` only proves
 * the merchant meant it. Every session, on every device, ends with it.
 */
export const account = {
  remove: () => api.del('/me/account', { body: { confirm: true } }),
};

/** Storefront configuration — theme, sections, payments, policies. Merged one level deep by the API. Delivery has its own endpoint. */
export const storeSettings = {
  get: (businessId) => api.get(`/businesses/${businessId}/settings`),
  update: (businessId, input) => api.patch(`/businesses/${businessId}/settings`, input),
};

const scope = (businessId) => `/businesses/${businessId}`;

/** Instagram rules are managed here; no Meta tokens are sent to the app. */
export const instagram = {
  status: (b) => api.get(`${scope(b)}/instagram`),
  connect: (b) => api.post(`${scope(b)}/instagram/connect`, {}),
  confirm: (b, input) => api.post(`${scope(b)}/instagram/confirm`, input),
  check: (b) => api.post(`${scope(b)}/instagram/check`, {}),
  disconnect: (b) => api.del(`${scope(b)}/instagram`),
  media: (b, after) => api.get(`${scope(b)}/instagram/media${qs(after ? {after}:{})}`),
  rules: (b, params) => api.get(`${scope(b)}/instagram/rules${qs(params)}`),
  rule: (b, id) => api.get(`${scope(b)}/instagram/rules/${encodeURIComponent(id)}`),
  createRule: (b, input) => api.post(`${scope(b)}/instagram/rules`, input),
  updateRule: (b, id, input) => api.patch(`${scope(b)}/instagram/rules/${encodeURIComponent(id)}`,input),
  deleteRule: (b, id) => api.del(`${scope(b)}/instagram/rules/${encodeURIComponent(id)}`),
  report: (b, params) => api.get(`${scope(b)}/instagram/report${qs(params)}`),
};


/**
 * Delivery methods and areas. Saved whole (PUT), never merged: the body is the complete
 * settings, so a save can never quietly reset something it left out.
 */
export const delivery = {
  get: (businessId) => api.get(`${scope(businessId)}/delivery`),
  save: (businessId, settings) => api.put(`${scope(businessId)}/delivery`, settings),
};

export const policies = {
  get: (businessId) => api.get(`${scope(businessId)}/policies`),
  /** Only what changed: `{ trade? , documents?: { [type]: { enabled?, content? } } }`. */
  update: (businessId, patch) => api.patch(`${scope(businessId)}/policies`, patch),
  /** The standard text from the store's current settings. Not saved. */
  template: (businessId, type) => api.get(`${scope(businessId)}/policies/${type}/template`),
};

/* ───────────── Catalogue ───────────── */

const purchasesPath = (b) => scope(b) + '/purchases';
export const purchases = {
  upload: (b, input) => api.post(purchasesPath(b) + '/upload', input),
  get: (b, id) => api.get(purchasesPath(b) + '/' + id),
  original: (b, id) => api.get(purchasesPath(b) + '/' + id + '/original'),
  history: (b, cursor) => api.get(purchasesPath(b) + '/history' + qs({cursor})),
  search: (b, q) => api.get(purchasesPath(b) + '/catalogue' + qs({q})),
  process: (b, id, method) => api.post(purchasesPath(b) + '/' + id + '/process', {method}),
  edit: (b, id, input) => api.patch(purchasesPath(b) + '/' + id, input),
  confirm: (b, id, version, itemId) => api.post(purchasesPath(b) + '/' + id + (itemId ? '/items/' + itemId + '/confirm' : '/confirm-all'), {version,requestId:idempotencyKey()}),
};

export const products = {
  list: (businessId, params) => api.get(`${scope(businessId)}/products${qs(params)}`),
  get: (businessId, productId) => api.get(`${scope(businessId)}/products/${productId}`),
  create: (businessId, input) => api.post(`${scope(businessId)}/products`, input),
  /** Up to 25 at once (a product import); answers each with { ok, product | error } in order. */
  createBatch: (businessId, products) => api.post(`${scope(businessId)}/products/batch`, { products }),
  update: (businessId, productId, input) => api.patch(`${scope(businessId)}/products/${productId}`, input),
  remove: (businessId, productId) => api.del(`${scope(businessId)}/products/${productId}`),
  /** Every product and size, small, a page at a time: the bill book's offline copy (src/lib/productCache.js). */
  catalog: (businessId, params) => api.get(`${scope(businessId)}/products/catalog${qs(params)}`),
  /** The product (and size) with this item code: { product, variant }. */
  byCode: (businessId, code) => api.get(`${scope(businessId)}/products/by-code/${encodeURIComponent(code)}`),
  setStock: (businessId, productId, input) =>
    api.patch(`${scope(businessId)}/products/${productId}/stock`, input, withKey()),
};

export const categories = {
  list: (businessId) => api.get(`${scope(businessId)}/categories`),
  create: (businessId, input) => api.post(`${scope(businessId)}/categories`, input),
  update: (businessId, categoryId, input) => api.patch(`${scope(businessId)}/categories/${categoryId}`, input),
  remove: (businessId, categoryId) => api.del(`${scope(businessId)}/categories/${categoryId}`),
  reorder: (businessId, order) => api.patch(`${scope(businessId)}/categories/reorder`, { order }),
};

/** Punch cards (docs/PRD/LOYALTY_PUNCH_CARDS.md). Free for every shop, so none of these is plan-gated. */
export const loyalty = {
  overview: (businessId) => api.get(`${scope(businessId)}/loyalty/program`),
  create: (businessId, input) => api.post(`${scope(businessId)}/loyalty/programs`, input),
  update: (businessId, programId, input) => api.patch(`${scope(businessId)}/loyalty/programs/${programId}`, input),
  /** action: 'pause' | 'resume' | 'end' */
  setStatus: (businessId, programId, action) => api.post(`${scope(businessId)}/loyalty/programs/${programId}/${action}`, {}),
  newPunchCode: (businessId) => api.post(`${scope(businessId)}/loyalty/punch-tokens`, {}),
  punchCodeStatus: (businessId, tokenId) => api.get(`${scope(businessId)}/loyalty/punch-tokens/${tokenId}`),
  /** { cardId } from the customer's QR, or { code } typed in. */
  lookup: (businessId, input) => api.post(`${scope(businessId)}/loyalty/redeem/lookup`, input),
  redeem: (businessId, cardId) => api.post(`${scope(businessId)}/loyalty/cards/${cardId}/redeem`, {}),
  undo: (businessId, cardId) => api.post(`${scope(businessId)}/loyalty/cards/${cardId}/undo-punch`, {}),
  log: (businessId) => api.get(`${scope(businessId)}/loyalty/log`),
};

export const coupons = {
  list: (businessId) => api.get(`${scope(businessId)}/coupons`),
  create: (businessId, input) => api.post(`${scope(businessId)}/coupons`, input),
  update: (businessId, couponId, input) => api.patch(`${scope(businessId)}/coupons/${couponId}`, input),
  remove: (businessId, couponId) => api.del(`${scope(businessId)}/coupons/${couponId}`),
};

/* ───────────── Orders ───────────── */

export const orders = {
  list: (businessId, params) => api.get(`${scope(businessId)}/orders${qs(params)}`),
  counts: (businessId) => api.get(`${scope(businessId)}/orders/counts`),
  get: (businessId, orderId) => api.get(`${scope(businessId)}/orders/${orderId}`),
  setStatus: (businessId, orderId, input) =>
    api.patch(`${scope(businessId)}/orders/${orderId}/status`, input, withKey()),
  cancel: (businessId, orderId, input) => api.post(`${scope(businessId)}/orders/${orderId}/cancel`, input, withKey()),
  /** The order's bill: numbered and frozen on the first call, the same bill after that. */
  invoice: (businessId, orderId) => api.post(`${scope(businessId)}/orders/${orderId}/invoice`, {}),
};

/**
 * Customer payments — a shopper paying the merchant by UPI, which the merchant verifies
 * by eye. This is not app-store billing and involves no payment SDK: the app only reads
 * a reference number the shopper typed and records the merchant's yes or no.
 */
export const payments = {
  get: (businessId, orderId) => api.get(`${scope(businessId)}/orders/${orderId}/payment`),
  verify: (businessId, orderId, input) =>
    api.post(`${scope(businessId)}/orders/${orderId}/payment/verify`, input, withKey()),
  reject: (businessId, orderId, input) =>
    api.post(`${scope(businessId)}/orders/${orderId}/payment/reject`, input, withKey()),
};

/* ───────────── Customers ───────────── */

export const customers = {
  list: (businessId, params) => api.get(`${scope(businessId)}/customers${qs(params)}`),
  get: (businessId, customerId) => api.get(`${scope(businessId)}/customers/${customerId}`),
  block: (businessId, customerId) => api.post(`${scope(businessId)}/customers/${customerId}/block`, {}),
  unblock: (businessId, customerId) => api.post(`${scope(businessId)}/customers/${customerId}/unblock`, {}),
};

/* ───────────── Insight ───────────── */

export const book = {
  sync: (businessId, body) => api.post(`${scope(businessId)}/book/sync`, body),
  changes: (businessId, params) => api.get(`${scope(businessId)}/book/changes${qs(params)}`),
};

export const analytics = {
  dashboard: (businessId) => api.get(`${scope(businessId)}/analytics/dashboard`),
  overview: (businessId, params) => api.get(`${scope(businessId)}/analytics${qs(params)}`),
};

export const notifications = {
  list: (businessId, params) => api.get(`${scope(businessId)}/notifications${qs(params)}`),
  unreadCount: (businessId) => api.get(`${scope(businessId)}/notifications/unread-count`),
  /**
   * The id is encoded because notification ids contain a '#', which starts a fragment in
   * a URL and would otherwise truncate the path — the server would receive only the
   * leading digits and answer 404.
   */
  markRead: (businessId, notificationId) =>
    api.post(`${scope(businessId)}/notifications/${encodeURIComponent(notificationId)}/read`, {}),
  markAllRead: (businessId) => api.post(`${scope(businessId)}/notifications/read-all`, {}),
};

/* ───────────── Uploads ───────────── */

export const uploads = {
  authorize: (businessId, input) => api.post(`${scope(businessId)}/uploads/authorize`, input),
  confirm: (businessId, input) => api.post(`${scope(businessId)}/uploads/confirm`, input),
  /** Up to 100 at once (a product import); confirm answers each item with { ok, upload | error }. */
  authorizeBatch: (businessId, items) => api.post(`${scope(businessId)}/uploads/authorize-batch`, { items }),
  confirmBatch: (businessId, items) => api.post(`${scope(businessId)}/uploads/confirm-batch`, { items }),
};

/* ───────────── Custom domains ───────────── */

/**
 * Connecting a domain the merchant owns to their store. Every call is scoped to the store, and
 * a domain is addressed by its id (never its hostname). The server decides everything that
 * matters — whether the plan allows it, whether the name is theirs — and the app only shows it.
 */
export const domains = {
  list: (businessId) => api.get(`${scope(businessId)}/domains`),
  add: (businessId, hostname) => api.post(`${scope(businessId)}/domains`, { hostname }),
  /** Asks the server to check the DNS records now. Returns the domain as it now stands. */
  verify: (businessId, domainId) => api.post(`${scope(businessId)}/domains/${domainId}/verify`, {}),
  /** `{ isPrimary }` and/or `{ enabled }`. */
  update: (businessId, domainId, input) => api.patch(`${scope(businessId)}/domains/${domainId}`, input),
  remove: (businessId, domainId) => api.del(`${scope(businessId)}/domains/${domainId}`),
};

/* ───────────── Subscription ───────────── */

/**
 * Read-only, and deliberately so.
 *
 * `status` tells the app what the merchant is entitled to. The app is consumption-only:
 * it never lists plans or prices, starts a checkout, or hands the merchant to one. There
 * is no method here that sells anything, and there must never be one.
 */
export const subscription = {
  status: () => api.get('/me/status'),
  /** The store's own plan usage (product counts, storage), not the billing state. */
  usage: (businessId) => api.get(`${scope(businessId)}/subscription`),
};
