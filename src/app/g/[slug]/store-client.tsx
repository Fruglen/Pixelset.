"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { GalleryPhoto } from "./gallery-view";
import { COUNTRIES, formatStoreMoney } from "@/lib/store-rates";
import { galleryT } from "@/lib/gallery-i18n";
import type { StoreKey } from "@/lib/gallery-i18n-store";
import { storeExtraT } from "@/lib/gallery-i18n-extra";
import { layoutsForProduct, needsDesign, type DesignData } from "@/lib/store-layouts";
import { AddressFields, DesignDialog, RoomMockup, ShopDialog, emptyShipTo, mockupScene, type ShipToForm } from "./store-extras";

type T = ReturnType<typeof galleryT>;

export type StoreData = {
  products: {
    id: string;
    name: string;
    category: string;
    description: string;
    variants: { id: string; name: string; priceCents: number }[];
    frames?: { name: string; priceCents: number }[];
    includes?: string[];
    allPhotos?: boolean; // one price for every photo in the gallery
    pickCount?: number; // download package: choose up to N photos for one price
    photoSlots?: number; // store build: multi-photo product (collage, photo strip)
    layoutIds?: string;
    mockupScene?: string;
  }[];
  storefrontUrl?: string; // store build (S52): the photographer's public store page
  showcase?: string[]; // store build (S08): ids of the photos the photographer chose for product previews
  storeOpen?: boolean;
  closedMessage?: string;
  currency?: string;
  taxMode?: string;
  taxEnabled: boolean;
  taxRate: number;
  digitalLicense: string;
  termsOfSale: string;
  policiesUrl?: string; // plans build (P18): the studio's terms and policies page
  policiesRequired?: boolean;
};

type CartLine = {
  productId: string;
  variantId: string;
  photoId: string;
  photoIds?: string[]; // "pick N" download package: every photo chosen so far
  pickCount?: number;
  qty: number;
  frame?: string; // Phase 5B: chosen frame option name
  design?: { layoutId: string; data: DesignData }; // store build: card or multi-photo design
  // display snapshots
  productName: string;
  variantName: string;
  unitCents: number;
  photoUrl: string;
  photoName: string;
};

type Totals = {
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  giftCard: number;
  total: number;
  couponError: string;
  giftCardError: string;
  freeProductName: string;
};

// Store currency (set from the photographer's store settings on each render).
let storeCurrency = "USD";
const money = (c: number) => formatStoreMoney(c, storeCurrency);

type ShippingGroup = {
  group: string;
  label: string;
  options: { id: string; name: string; speed: string; cents: number; pickup?: boolean; pickupAddress?: string; pickupNote?: string }[];
  pickup?: boolean;
  selectedId: string;
  selectedName: string;
  cents: number;
};
type PaymentMethod = { id: string; label: string; instructions?: string };

const CATEGORIES = ["PRINT", "CANVAS", "METAL", "ACRYLIC", "WOOD", "FRAMED", "ALBUM", "CARD", "DIGITAL", "PACKAGE"];
const categoryLabel = (tr: T, cat: string) => (CATEGORIES.includes(cat) ? tr.t(`cat_${cat}` as StoreKey) : cat);

// optIn (G111): the mailing list consent sentence to show at checkout, "" for none.
export function useGalleryStore(slug: string, store: StoreData | null, lang = "en", optIn = "", photos: GalleryPhoto[] = []) {
  const tr = useMemo(() => galleryT(lang), [lang]);
  const { t } = tr;
  const storageKey = `pxl_cart_${slug}`;
  const [cart, setCart] = useState<CartLine[]>([]);
  const [buyPhoto, setBuyPhoto] = useState<GalleryPhoto | null>(null);
  const [buyProductId, setBuyProductId] = useState<string | null>(null);
  const [shop, setShop] = useState<{ category: string } | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [toast, setToast] = useState(false);

  // "Item added to cart" toast: auto-clear after 2.5s.
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(false), 2500);
    return () => clearTimeout(id);
  }, [toast]);

  // Hydrate cart from localStorage
  useEffect(() => {
    if (!store) return;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setCart(parsed);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Arriving from the website's print store (?shop=1) opens the shop straight away.
  useEffect(() => {
    if (!store || store.storeOpen === false || photos.length === 0) return;
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get("shop") === "1") {
        setShop({ category: "" });
        q.delete("shop");
        window.history.replaceState(null, "", `${window.location.pathname}${q.toString() ? `?${q}` : ""}`);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos.length > 0]);

  const persist = useCallback(
    (next: CartLine[]) => {
      setCart(next);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {}
    },
    [storageKey]
  );

  const cartCount = cart.reduce((s, l) => s + l.qty, 0);
  const cartSubtotal = cart.reduce((s, l) => s + l.qty * l.unitCents, 0);
  storeCurrency = store?.currency || "USD";
  const closed = !!store && store.storeOpen === false;

  const element = closed ? (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] bg-white text-ink text-sm rounded-full shadow-lg px-5 py-2.5 border border-neutral-200">
      {store?.closedMessage || t("storeClosed")}
    </div>
  ) : store ? (
    <>
      {shop && !buyPhoto && (
        <ShopDialog
          lang={tr.lang}
          products={store.products.map((p) => ({ id: p.id, name: p.name, category: p.category, mockupScene: p.mockupScene, sizeName: p.variants[0]?.name ?? "", price: priceLabel(tr, p) }))}
          photos={photos.filter((ph) => !ph.isPrivate && ph.mediaType !== "VIDEO").map((ph) => ({ id: ph.id, url: ph.url, filename: ph.filename, portrait: (ph.height ?? 0) > (ph.width ?? 0) }))}
          showcase={store.showcase ?? []}
          startCategory={shop.category}
          onClose={() => setShop(null)}
          onPick={(photoId, productId) => {
            const ph = photos.find((x) => x.id === photoId);
            if (!ph) return;
            setBuyProductId(productId);
            setBuyPhoto(ph);
          }}
        />
      )}
      {buyPhoto && (
        <BuyDialog
          key={`${buyPhoto.id}:${buyProductId ?? ""}`}
          tr={tr}
          store={store}
          photo={buyPhoto}
          photos={photos}
          startProductId={buyProductId}
          cartSubtotal={cartSubtotal}
          cartCount={cartCount}
          onClose={() => {
            setBuyPhoto(null);
            setBuyProductId(null);
          }}
          onViewCart={() => {
            setBuyPhoto(null);
            setBuyProductId(null);
            setShop(null);
            setCartOpen(true);
          }}
          onAdd={(line) => {
            // "Pick N" download package: more photos join the same package until it is full.
            if (line.pickCount) {
              const open = cart.find(
                (l) => l.productId === line.productId && l.variantId === line.variantId && l.pickCount && (l.photoIds ?? [l.photoId]).length < l.pickCount
              );
              const already = cart.some((l) => l.productId === line.productId && l.variantId === line.variantId && (l.photoIds ?? [l.photoId]).includes(line.photoId));
              if (!already) {
                persist(
                  open
                    ? cart.map((l) => (l === open ? { ...l, photoIds: [...(l.photoIds ?? [l.photoId]), line.photoId] } : l))
                    : [...cart, { ...line, photoIds: [line.photoId] }]
                );
              }
              setToast(true);
              return;
            }
            const existing = line.design ? undefined : cart.find(
              (l) =>
                !l.design &&
                l.productId === line.productId &&
                l.variantId === line.variantId &&
                l.photoId === line.photoId &&
                (l.frame ?? "") === (line.frame ?? "")
            );
            const next = existing
              ? cart.map((l) => (l === existing ? { ...l, qty: l.qty + line.qty } : l))
              : [...cart, line];
            persist(next);
            // The modal stays open, a toast confirms the
            // add, and the modal's VIEW CART button opens the cart drawer.
            setToast(true);
          }}
        />
      )}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] bg-black text-white text-sm rounded-full shadow-lg px-5 py-2.5">
          {t("itemAdded")}
        </div>
      )}
      {cartOpen && (
        <CartDrawer
          tr={tr}
          cart={cart}
          onClose={() => setCartOpen(false)}
          onRemove={(i) => persist(cart.filter((_, j) => j !== i))}
          onQty={(i, qty) => persist(cart.map((l, j) => (j === i ? { ...l, qty } : l)))}
          onCheckout={() => {
            setCartOpen(false);
            setCheckoutOpen(true);
          }}
        />
      )}
      {checkoutOpen && (
        <CheckoutDialog
          tr={tr}
          slug={slug}
          store={store}
          cart={cart}
          optIn={optIn}
          onClose={() => setCheckoutOpen(false)}
          onComplete={() => persist([])}
        />
      )}
    </>
  ) : null;

  return {
    enabled: !!store && !closed && store.products.length > 0,
    cartCount,
    buy: (photo: GalleryPhoto) => {
      setBuyProductId(null);
      setBuyPhoto(photo);
    },
    /** Open the shop: every product shown with this gallery's own photos. */
    shop: (category = "") => setShop({ category }),
    openCart: () => setCartOpen(true),
    element,
  };
}

// ---------------------------------------------------------------- buy dialog

// The five store tabs, mapped from Pixora's flat product categories.
type StoreTab = "DIGITAL" | "PRINTS" | "WALL_ART" | "CARDS" | "ALBUMS_BOOKS";
const TAB_ORDER: StoreTab[] = ["DIGITAL", "PRINTS", "WALL_ART", "CARDS", "ALBUMS_BOOKS"];
const TAB_FOR_CATEGORY: Record<string, StoreTab> = {
  DIGITAL: "DIGITAL",
  PRINT: "PRINTS",
  CANVAS: "WALL_ART",
  METAL: "WALL_ART",
  ACRYLIC: "WALL_ART",
  WOOD: "WALL_ART",
  FRAMED: "WALL_ART",
  CARD: "CARDS",
  ALBUM: "ALBUMS_BOOKS",
  PACKAGE: "ALBUMS_BOOKS",
};
const tabForProduct = (prod: StoreData["products"][number]): StoreTab => TAB_FOR_CATEGORY[prod.category] ?? "PRINTS";
const tabLabel = (tr: T, tab: StoreTab) => tr.t(`tab_${tab}` as StoreKey);
const startingPrice = (prod: StoreData["products"][number]) =>
  prod.variants.reduce((min, v) => Math.min(min, v.priceCents), prod.variants[0]?.priceCents ?? 0);
const priceLabel = (tr: T, prod: StoreData["products"][number]) =>
  prod.variants.length > 1 ? tr.t("fromPrice", { price: money(startingPrice(prod)) }) : money(startingPrice(prod));

function BuyDialog({
  tr,
  store,
  photo,
  photos,
  startProductId = null,
  cartSubtotal,
  cartCount,
  onClose,
  onViewCart,
  onAdd,
}: {
  tr: T;
  store: StoreData;
  photo: GalleryPhoto;
  photos: GalleryPhoto[];
  startProductId?: string | null;
  cartSubtotal: number;
  cartCount: number;
  onClose: () => void;
  onViewCart: () => void;
  onAdd: (line: CartLine) => void;
}) {
  const { t } = tr;

  const tabs = useMemo(
    () => TAB_ORDER.filter((tab) => store.products.some((prod) => tabForProduct(prod) === tab)),
    [store.products]
  );
  const startProduct = startProductId ? store.products.find((p) => p.id === startProductId) : undefined;
  const [activeTab, setActiveTab] = useState<StoreTab>(() => tabForProduct(startProduct ?? store.products[0]) ?? "PRINTS");
  const tabProducts = store.products.filter((prod) => tabForProduct(prod) === activeTab);

  const [productId, setProductId] = useState<string | null>(startProduct?.id ?? null);
  const product = productId ? store.products.find((p) => p.id === productId) ?? null : null;
  const [variantId, setVariantId] = useState(startProduct?.variants[0]?.id ?? "");
  const variant = product?.variants.find((v) => v.id === variantId) ?? product?.variants[0];
  const [qty, setQty] = useState(1);
  const [frameName, setFrameName] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const frames = product?.frames ?? [];
  const frame = frames.find((f) => f.name === frameName);
  const unit = (variant?.priceCents ?? 0) + (frame?.priceCents ?? 0);

  const openProduct = (prod: StoreData["products"][number]) => {
    setProductId(prod.id);
    setVariantId(prod.variants[0]?.id ?? "");
    setQty(1);
    setFrameName("");
    setShowDetails(false);
  };

  const longDescription = !!product && product.description.length > 180;
  // Store build: cards and multi-photo products open the designer; wall art and prints show in a room, to scale.
  const x = storeExtraT(tr.lang);
  const [designing, setDesigning] = useState(false);
  const designable = !!product && needsDesign(product);
  const designLayouts = product && designable ? layoutsForProduct(product) : [];
  const designPhotos = useMemo(
    () => (photos.length ? photos : [photo]).filter((ph) => !ph.isPrivate && ph.mediaType !== "VIDEO").map((ph) => ({ id: ph.id, url: ph.url, filename: ph.filename })),
    [photos, photo]
  );
  const scene = product && variant && !designable ? mockupScene(product.category, variant.name, product.mockupScene) : "none";
  const portrait = (photo.height ?? 0) > (photo.width ?? 0);

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      {designing && product && variant && designLayouts.length > 0 && (
        <div onClick={(e) => e.stopPropagation()}>
          <DesignDialog
            lang={tr.lang}
            productName={product.name}
            sizeName={variant.name}
            layouts={designLayouts}
            photos={designPhotos}
            startPhotoId={photo.id}
            addLabel={x("addDesign")}
            onClose={() => setDesigning(false)}
            onDone={(r) => {
              onAdd({
                productId: product.id,
                variantId: variant.id,
                photoId: r.data.slots[0] || photo.id,
                qty,
                design: { layoutId: r.layoutId, data: r.data },
                productName: product.name,
                variantName: variant.name,
                unitCents: variant.priceCents,
                photoUrl: r.firstPhotoUrl || photo.url,
                photoName: r.data.slots.length > 1 ? x("photoCount", { n: r.data.slots.length }) : photo.filename,
              });
              setDesigning(false);
              setProductId(null);
            }}
          />
        </div>
      )}
      <div className="bg-white rounded-lg w-full max-w-3xl text-ink flex flex-col overflow-hidden max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 pt-4">
          <h3 className="font-display text-lg">{t("buyPhoto")}</h3>
          <div className="flex items-center gap-4">
            {store.storefrontUrl ? (
              <a href={store.storefrontUrl} target="_blank" rel="noreferrer" className="text-xs tracking-wide text-neutral-500 hover:text-neutral-900" data-testid="visit-store">
                {t("visitStore").toUpperCase()} &gt;
              </a>
            ) : null}
            <button onClick={onClose} className="text-neutral-400 hover:text-neutral-900">✕</button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row flex-1 min-h-0">
          <div className="md:w-1/2 bg-[#f5efe3] flex items-center justify-center p-4 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {product && variant && scene !== "none" ? (
              <RoomMockup photoUrl={photo.url} portrait={portrait} category={product.category} sizeName={variant.name} frame={frame?.name ?? ""} scene={scene} lang={tr.lang} className="w-full" />
            ) : (
              <img src={photo.url} alt={photo.filename} className="max-h-72 md:max-h-96 object-contain" />
            )}
          </div>

          <div className="md:w-1/2 p-5 overflow-y-auto">
            {product && variant ? (
              <div className="space-y-3">
                <button type="button" onClick={() => setProductId(null)} className="text-sm text-neutral-500 hover:text-neutral-900">
                  ← {t("back")}
                </button>
                <div>
                  <h4 className="font-medium">{product.name}</h4>
                  <p className="text-sm text-neutral-500">{money(variant.priceCents)}</p>
                  <p className="text-xs text-neutral-400">{photo.filename}</p>
                </div>
                {product.description && (
                  <div>
                    <p className="text-sm text-neutral-600">{longDescription && !showDetails ? `${product.description.slice(0, 180)}…` : product.description}</p>
                    {longDescription && (
                      <button type="button" onClick={() => setShowDetails(!showDetails)} className="text-xs tracking-wide text-neutral-500 hover:text-neutral-900 mt-1">
                        {(showDetails ? t("hideDetails") : t("moreDetails")).toUpperCase()} &gt;
                      </button>
                    )}
                  </div>
                )}
                {product.includes && product.includes.length > 0 && (
                  <p className="text-xs text-neutral-600">
                    <span className="font-medium">{t("includes")}</span> {product.includes.join(", ")}
                  </p>
                )}

                <div>
                  <label className="label">{product.category === "DIGITAL" ? t("option") : t("size")}</label>
                  <div className="space-y-1.5">
                    {product.variants.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setVariantId(v.id)}
                        className={`w-full flex justify-between items-center border rounded-md px-3 py-2 text-sm ${
                          v.id === variant.id ? "border-neutral-900 ring-1 ring-neutral-900" : "border-neutral-300 hover:border-neutral-500"
                        }`}
                      >
                        <span>{v.name}</span>
                        <span className="font-medium">{money(v.priceCents)}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {frames.length > 0 && (
                  <div>
                    <label className="label">{t("frame")}</label>
                    <select className="input" value={frameName} onChange={(e) => setFrameName(e.target.value)}>
                      <option value="">{product.category === "FRAMED" ? t("chooseFrame") : t("noFrame")}</option>
                      {frames.map((f) => (
                        <option key={f.name} value={f.name}>
                          {f.name}
                          {f.priceCents ? `, +${money(f.priceCents)}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {product.category !== "DIGITAL" ? (
                  <div>
                    <label className="label">{t("quantity")}</label>
                    <div className="flex items-center gap-2">
                      <button type="button" className="btn-secondary !px-3" onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                      <span className="w-8 text-center text-sm">{qty}</span>
                      <button type="button" className="btn-secondary !px-3" onClick={() => setQty(Math.min(50, qty + 1))}>+</button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-neutral-400">
                    {product.allPhotos ? `${t("allPhotosNote")} ` : product.pickCount ? `${t("pickNote", { count: String(product.pickCount) })} ` : ""}
                    {t("digitalDelivery")}
                  </p>
                )}

                {designable && (
                  <button type="button" className="btn-primary w-full min-h-[44px]" data-testid="design-open" onClick={() => setDesigning(true)}>
                    {x("design")}
                  </button>
                )}
                <button
                  className={designable ? "hidden" : "btn-primary w-full"}
                  disabled={product.category === "FRAMED" && frames.length > 0 && !frame}
                  onClick={() => {
                    onAdd({
                      productId: product.id,
                      variantId: variant.id,
                      photoId: product.allPhotos && product.category === "DIGITAL" ? "" : photo.id,
                      pickCount: product.category === "DIGITAL" && !product.allPhotos && product.pickCount ? product.pickCount : undefined,
                      qty: product.category === "DIGITAL" ? 1 : qty,
                      frame: frame?.name,
                      productName: product.name,
                      variantName: frame ? `${variant.name}, ${frame.name}` : variant.name,
                      unitCents: unit,
                      photoUrl: photo.url,
                      photoName: product.allPhotos && product.category === "DIGITAL" ? t("allPhotosLine") : photo.filename,
                    });
                    setProductId(null);
                  }}
                >
                  {t("addToCartPlain")}
                </button>
              </div>
            ) : (
              <div>
                <p className="text-xs text-neutral-400 mb-3">{photo.filename}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-2 border-b border-neutral-200 pb-2 mb-2">
                  {tabs.map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveTab(tab)}
                      className={`text-xs tracking-wide pb-1 ${
                        tab === activeTab ? "text-neutral-900 font-medium border-b-2 border-neutral-900 -mb-[9px]" : "text-neutral-400 hover:text-neutral-700"
                      }`}
                    >
                      {tabLabel(tr, tab).toUpperCase()}
                    </button>
                  ))}
                </div>
                <div>
                  {tabProducts.map((prod) => (
                    <button
                      key={prod.id}
                      type="button"
                      onClick={() => openProduct(prod)}
                      className="w-full flex items-center justify-between gap-3 border-b border-neutral-100 py-2.5 text-sm text-left hover:bg-neutral-50"
                    >
                      <span>{prod.name}</span>
                      <span className="flex items-center gap-2 shrink-0">
                        <span className="font-medium">{priceLabel(tr, prod)}</span>
                        <span className="text-neutral-400">›</span>
                      </span>
                    </button>
                  ))}
                </div>
                <h4 className="text-sm font-medium mt-5 mb-3">{t("shopAll", { category: tabLabel(tr, activeTab) })}</h4>
                <div className="grid grid-cols-3 gap-3">
                  {tabProducts.map((prod) => (
                    <button key={prod.id} type="button" onClick={() => openProduct(prod)} className="text-left">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo.url} alt="" className="aspect-square w-full object-cover rounded bg-[#f5efe3]" />
                      <span className="block text-xs mt-1.5 truncate">{prod.name}</span>
                      <span className="block text-xs text-neutral-500">{priceLabel(tr, prod)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-neutral-200 px-5 py-3">
          <span className="text-sm tracking-wide">
            {t("subtotal").toUpperCase()}: <span className="font-medium">{money(cartSubtotal)}</span>
          </span>
          <button type="button" onClick={onViewCart} className="bg-black text-white text-sm tracking-wide px-5 py-2.5 rounded hover:bg-neutral-800">
            {t("viewCart", { count: cartCount }).toUpperCase()}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- cart drawer

function CartDrawer({
  tr,
  cart,
  onClose,
  onRemove,
  onQty,
  onCheckout,
}: {
  tr: T;
  cart: CartLine[];
  onClose: () => void;
  onRemove: (index: number) => void;
  onQty: (index: number, qty: number) => void;
  onCheckout: () => void;
}) {
  const subtotal = cart.reduce((s, l) => s + l.qty * l.unitCents, 0);
  const { t } = tr;
  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-black/40" onClick={onClose}>
      <aside className="w-full max-w-md bg-white h-full flex flex-col text-ink" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-b border-neutral-200">
          <h2 className="font-display text-xl">{t("yourCart")}</h2>
          <button onClick={onClose} className="text-neutral-400 hover:text-neutral-900">✕</button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {cart.length === 0 && <p className="text-sm text-neutral-400">{t("cartEmpty")}</p>}
          {cart.map((l, i) => (
            <div key={`${l.productId}-${l.variantId}-${l.photoId}-${l.frame ?? ""}-${i}`} className="flex gap-3 items-start">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={l.photoUrl} alt="" className="h-16 w-16 object-cover rounded" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">
                  {l.productName}, {l.variantName}
                </p>
                <p className="text-xs text-neutral-400 truncate">
                  {l.pickCount ? t("pickChosen", { chosen: String((l.photoIds ?? [l.photoId]).length), count: String(l.pickCount) }) : l.photoName}
                </p>
                <div className="flex items-center gap-2 mt-1">
                  {!l.pickCount && l.photoId ? (
                    <>
                      <button className="text-xs border rounded px-1.5" onClick={() => onQty(i, Math.max(1, l.qty - 1))}>−</button>
                      <span className="text-xs">{l.qty}</span>
                      <button className="text-xs border rounded px-1.5" onClick={() => onQty(i, Math.min(50, l.qty + 1))}>+</button>
                    </>
                  ) : null}
                  <button className="text-xs underline text-red-500 ml-2" onClick={() => onRemove(i)}>
                    {t("remove")}
                  </button>
                </div>
              </div>
              <p className="text-sm font-medium shrink-0">{money(l.qty * l.unitCents)}</p>
            </div>
          ))}
        </div>
        <div className="p-5 border-t border-neutral-200 space-y-3">
          <div className="flex justify-between text-sm">
            <span>{t("subtotal")}</span>
            <span className="font-medium">{money(subtotal)}</span>
          </div>
          <button className="btn-primary w-full" disabled={cart.length === 0} onClick={onCheckout}>
            {t("checkout")}
          </button>
        </div>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------- checkout

function CheckoutDialog({
  tr,
  slug,
  store,
  cart,
  optIn,
  onClose,
  onComplete,
}: {
  tr: T;
  slug: string;
  store: StoreData;
  cart: CartLine[];
  optIn: string;
  onClose: () => void;
  onComplete: () => void;
}) {
  const { t, te } = tr;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [joinList, setJoinList] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const x = storeExtraT(tr.lang);
  const [shipTo, setShipTo] = useState<ShipToForm>(emptyShipTo());
  const [shipCountries, setShipCountries] = useState<{ code: string; name: string }[]>([]);
  const [pickup, setPickup] = useState(false);
  const [shipCountryError, setShipCountryError] = useState("");
  const [taxSource, setTaxSource] = useState("");
  const [coupon, setCoupon] = useState("");
  const [giftCard, setGiftCard] = useState("");
  const country = shipTo.country;
  const region = shipTo.region;
  const [shipSel, setShipSel] = useState<Record<string, string>>({});
  const [groups, setGroups] = useState<ShippingGroup[]>([]);
  const [payMethods, setPayMethods] = useState<PaymentMethod[]>([]);
  const [payMethod, setPayMethod] = useState("");
  const [onlineOn, setOnlineOn] = useState(false);
  const [minOrderError, setMinOrderError] = useState("");
  const [taxLabel, setTaxLabel] = useState("");
  const [totals, setTotals] = useState<Totals | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{
    orderNumber: string;
    totals: Totals;
    downloads: { photoName: string; productName: string; url: string; expires: string }[];
    awaitingPayment: boolean;
    offlineInstructions: string;
    emailDelivered: boolean;
    receiptUrl: string;
    payOnline: boolean;
    paymentError: string;
    pickupAddress?: string;
    pickupNote?: string;
  } | null>(null);

  const hasPhysical = cart.some((l) => {
    const p = store.products.find((x) => x.id === l.productId);
    return p?.category !== "DIGITAL";
  });

  const lines = cart.map((l) => ({ productId: l.productId, variantId: l.variantId, photoId: l.photoId, photoIds: l.photoIds, qty: l.qty, frame: l.frame ?? "", design: l.design }));
  // The address is sent with every preview so shipping choices and tax match where the order is going.
  const extras = { country, region, shipping: shipSel, ...(hasPhysical ? { shipTo: { ...shipTo, name } } : {}) };
  const previewKey = JSON.stringify({ country, region, shipSel, postal: shipTo.postal, city: shipTo.city });

  const preview = useCallback(async () => {
    const res = await fetch(`/api/gallery/${slug}/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines, couponCode: coupon, giftCardCode: giftCard, ...extras, confirm: false }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setError("");
      setTotals(json.totals);
      setGroups(json.shippingGroups ?? []);
      setTaxLabel(json.taxLabel ?? "");
      setTaxSource(json.taxSource ?? "");
      setPickup(!!json.pickup);
      setShipCountryError(json.shipCountryError ?? "");
      const list: { code: string; name: string }[] = json.shipCountries ?? [];
      setShipCountries(list);
      // Start on a country the store ships to.
      if (hasPhysical && list.length > 0 && !list.some((c) => c.code === shipTo.country) && !json.pickup) setShipTo((cur) => ({ ...cur, country: list[0].code, region: "" }));
      const methods: PaymentMethod[] = json.paymentMethods ?? [];
      setPayMethods(methods);
      setOnlineOn(!!json.onlinePaymentEnabled);
      setMinOrderError(json.minOrderError ?? "");
      setPayMethod((cur) => (methods.some((m) => m.id === cur) ? cur : methods[0]?.id ?? ""));
    } else setError(te(json.error));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coupon, giftCard, slug, JSON.stringify(lines), previewKey]);

  useEffect(() => {
    preview();
  }, [preview]);

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch(`/api/gallery/${slug}/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lines,
        couponCode: coupon,
        giftCardCode: giftCard,
        customerName: name,
        customerEmail: email,
        paymentMethod: payMethod,
        ...extras,
        acceptPolicies: agreed,
        confirm: true,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setBusy(false);
      return setError(te(json.error, t("couldNotOrder")));
    }
    // G111: the buyer ticked the mailing list box. Never blocks the order.
    if (optIn && joinList) {
      await fetch(`/api/gallery/${slug}/subscribe`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, name, source: "CHECKOUT" }),
        keepalive: true,
      }).catch(() => undefined);
    }
    // Card, wallet or PayPal: the order is saved, now pay on the secure page.
    if (json.checkoutUrl) {
      onComplete();
      window.location.href = json.checkoutUrl;
      return;
    }
    setBusy(false);
    setDone({
      orderNumber: json.orderNumber,
      totals: json.totals,
      downloads: json.downloads ?? [],
      awaitingPayment: !!json.awaitingPayment,
      offlineInstructions: json.offlineInstructions ?? "",
      emailDelivered: !!json.emailDelivered,
      receiptUrl: json.receiptUrl ?? "",
      payOnline: !!json.awaitingPayment && json.paymentMethod !== "offline",
      paymentError: json.paymentError ?? "",
      pickupAddress: json.pickupAddress ?? "",
      pickupNote: json.pickupNote ?? "",
    });
    onComplete();
  }

  if (done) {
    return (
      <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4">
        <div className="bg-white rounded-lg w-full max-w-md text-ink p-6 space-y-4 max-h-[90vh] overflow-y-auto">
          <div className="text-center">
            <p className="text-3xl mb-2">✓</p>
            <h3 className="font-display text-xl">{t("thankYouOrder", { number: done.orderNumber })}</h3>
            <p className="text-sm text-neutral-500 mt-1">
              {done.emailDelivered
                ? t("confirmEmailSent")
                : t("noEmailKeep")}{" "}
              {done.awaitingPayment ? t("dueOffline", { amount: money(done.totals.total) }) : t("giftCovered")}
            </p>
          </div>
          {done.awaitingPayment && done.payOnline && (
            <div className="border border-amber-200 bg-amber-50 rounded-md p-4 text-sm space-y-2">
              <p>{t("payNotFinished")}</p>
              {done.paymentError ? <p className="text-red-700">{done.paymentError}</p> : null}
              {done.receiptUrl ? (
                <a href={done.receiptUrl} className="btn-primary w-full inline-flex items-center justify-center min-h-[44px]">
                  {t("payNow")}
                </a>
              ) : null}
            </div>
          )}
          {done.awaitingPayment && !done.payOnline && (
            <div className="border border-amber-200 bg-amber-50 rounded-md p-4 text-sm space-y-1">
              <p>{onlineOn ? "" : t("payNotConnected")}</p>
              <p className="font-medium">{t("howToPay")}</p>
              <p className="text-neutral-600 whitespace-pre-line">
                {done.offlineInstructions || t("photographerWillContact")}
              </p>
              <p className="text-xs text-neutral-500">{t("processedOnPayment")}</p>
            </div>
          )}
          {done.pickupAddress ? (
            <div className="border border-neutral-200 rounded-md p-4 text-sm space-y-1" data-testid="pickup-done">
              <p className="font-medium">{x("pickupFrom")}</p>
              <p className="text-neutral-600">{done.pickupAddress}</p>
              {done.pickupNote ? <p className="text-xs text-neutral-500">{done.pickupNote}</p> : null}
            </div>
          ) : null}
          {done.downloads.length > 0 && (
            <div className="border border-neutral-200 rounded-md p-4 space-y-2">
              <p className="text-sm font-medium">{t("yourDownloads")}</p>
              <p className="text-xs text-neutral-400">{t("linksValid")}</p>
              {done.downloads.map((d) => (
                <a key={d.url} href={d.url} className="block text-sm underline" download>
                  ⬇ {d.photoName}, {d.productName}
                </a>
              ))}
              <p className="text-[11px] text-neutral-400 whitespace-pre-line border-t border-neutral-100 pt-2">
                {store.digitalLicense}
              </p>
            </div>
          )}
          <button className="btn-primary w-full" onClick={onClose}>
            {t("backToGallery")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <form
        onSubmit={placeOrder}
        className="bg-white rounded-lg w-full max-w-lg text-ink p-6 space-y-3 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-xl">{t("checkout")}</h3>
          <button type="button" onClick={onClose} className="text-neutral-400 hover:text-neutral-900">✕</button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">{t("name")}</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div>
            <label className="label">{t("email")}</label>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
        </div>
        {optIn && (
          <label className="flex items-start gap-3 min-h-[44px] text-sm text-neutral-600 cursor-pointer">
            <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={joinList} onChange={(e) => setJoinList(e.target.checked)} />
            <span>{optIn}</span>
          </label>
        )}
        {(hasPhysical || store.taxEnabled) && (
          <AddressFields
            lang={tr.lang}
            value={shipTo}
            onChange={setShipTo}
            countries={shipCountries.length ? shipCountries : COUNTRIES.filter((c) => c.code !== "OTHER").map((c) => ({ code: c.code, name: t(`country_${c.code}` as StoreKey) }))}
            pickup={!hasPhysical || pickup}
          />
        )}
        {hasPhysical && pickup && <p className="text-xs text-neutral-500" data-testid="pickup-note">{x("pickupNoAddress")}</p>}
        {shipCountryError && <p className="text-sm text-amber-700" data-testid="ship-country-error">{shipCountryError}</p>}
        {groups.map((g) =>
          g.options.length > 0 ? (
            <div key={g.group}>
              <label className="label">{t("shipping")}{groups.length > 1 ? `, ${(g.group === "SELF" ? t("shippedStudio") : t("shippedLab")).toLowerCase()}` : ""}</label>
              <div className="space-y-1.5">
                {g.options.map((o) => (
                  <label key={o.id} className="flex items-center gap-3 min-h-[44px] text-sm border border-neutral-200 rounded-md px-3 py-2 cursor-pointer" data-pickup={o.pickup ? "1" : undefined}>
                    <input
                      type="radio"
                      name={`ship-${g.group}`}
                      checked={g.selectedId === o.id}
                      onChange={() => setShipSel({ ...shipSel, [g.group]: o.id })}
                    />
                    <span className="flex-1">
                      {o.name}
                      {o.speed && <span className="text-xs text-neutral-400"> · {o.speed}</span>}
                      {o.pickup && o.pickupAddress ? <span className="block text-xs text-neutral-500">{x("pickupFrom")}: {o.pickupAddress}</span> : null}
                    </span>
                    <span className="font-medium">{o.cents === 0 ? t("free") : money(o.cents)}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : null
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">{t("couponCode")}</label>
            <input className="input uppercase" value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} placeholder={t("optional")} />
            {totals?.couponError && <p className="text-xs text-red-600 mt-1">{te(totals.couponError)}</p>}
            {totals && !totals.couponError && coupon && (
              <p className="text-xs text-green-600 mt-1">
                {totals.freeProductName ? t("appliedFree", { product: totals.freeProductName }) : t("applied")}
              </p>
            )}
          </div>
          <div>
            <label className="label">{t("giftCard")}</label>
            <input className="input uppercase" value={giftCard} onChange={(e) => setGiftCard(e.target.value.toUpperCase())} placeholder="GC-…" />
            {totals?.giftCardError && <p className="text-xs text-red-600 mt-1">{te(totals.giftCardError)}</p>}
          </div>
        </div>

        {totals && (
          <div className="border border-neutral-200 rounded-md p-3 text-sm space-y-1">
            <Row label={t("subtotal")} value={money(totals.subtotal)} />
            {totals.discount > 0 && <Row label={t("discount")} value={`−${money(totals.discount)}`} />}
            {hasPhysical && <Row label={t("shipping")} value={totals.shipping === 0 ? t("free") : money(totals.shipping)} />}
            {store.taxEnabled && <Row label={taxLabel ? te(taxLabel) : t("tax")} value={money(totals.tax)} />}
            {store.taxEnabled && taxSource === "STRIPE" && <p className="text-[11px] text-neutral-400" data-testid="tax-stripe-note">{x("taxStripe")}</p>}
            {totals.giftCard > 0 && <Row label={t("giftCard")} value={`−${money(totals.giftCard)}`} />}
            <div className="flex justify-between font-medium border-t border-neutral-100 pt-1">
              <span>{t("totalDue")}</span>
              <span>{money(totals.total)}</span>
            </div>
          </div>
        )}

        {(totals?.total ?? 1) > 0 && onlineOn && (
          <fieldset className="space-y-2">
            <legend className="label">{t("payHow")}</legend>
            {payMethods.map((m) => (
              <label key={m.id} className="flex items-start gap-3 min-h-[44px] border border-neutral-200 rounded-md px-3 py-2.5 text-sm cursor-pointer">
                <input type="radio" name="pay-method" className="mt-1" checked={payMethod === m.id} onChange={() => setPayMethod(m.id)} />
                <span>
                  <span className="font-medium">{m.id === "card" ? t("payCardWallet") : m.id === "paypal" ? t("payPaypal") : t("payDirect")}</span>
                  {m.id === "offline" && payMethod === "offline" ? (
                    <span className="block text-xs text-neutral-500 whitespace-pre-line mt-0.5">{m.instructions || t("photographerWillContact")}</span>
                  ) : null}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {(totals?.total ?? 1) > 0 && !onlineOn && (
          <div className="text-xs text-neutral-600 bg-neutral-50 rounded-md p-3 space-y-1" data-payments="not-connected">
            <p className="font-medium">{t("payNotConnected")}</p>
            <p className="whitespace-pre-line">
              {payMethods.find((m) => m.id === "offline")?.instructions || t("photographerWillContact")}
            </p>
          </div>
        )}
        {minOrderError && <p className="text-sm text-amber-700">{minOrderError}</p>}

        {error && <p className="text-sm text-red-600">{error}</p>}
        {store.termsOfSale && <p className="text-[11px] text-neutral-400">{store.termsOfSale}</p>}
        {store.policiesUrl ? (
          store.policiesRequired ? (
            <label className="flex items-start gap-3 min-h-[44px] text-sm" data-testid="policy-agree">
              <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} required />
              <span>
                {x("policyAgree")}.{" "}
                <a className="underline" href={store.policiesUrl} target="_blank" rel="noreferrer">
                  {x("policyRead")}
                </a>
              </span>
            </label>
          ) : (
            <p className="text-xs text-neutral-500">
              <a className="underline inline-flex items-center min-h-[44px]" href={store.policiesUrl} target="_blank" rel="noreferrer">
                {x("policyTerms")}
              </a>
            </p>
          )
        ) : null}
        <button className="btn-primary w-full min-h-[44px]" disabled={busy || Boolean(minOrderError) || Boolean(shipCountryError)}>
          {(totals?.total ?? 1) > 0 && onlineOn && payMethod !== "offline" ? (busy ? t("payOpening") : t("payContinue")) : busy ? t("placingOrder") : t("placeOrder")}
        </button>
      </form>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-neutral-600">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
