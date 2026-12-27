"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { rotuloMetodoEnvio } from "@/lib/shipping-shared";
import { BAIRROS_FORTALEZA } from "@/lib/bairros-fortaleza";
import { ORIGEM_ENTREGA_PADRAO, calcularFrete } from "@/lib/frete-distancia";
import { FREE_DATABASE_LIMIT_BYTES, formatBytes, formatPercent, percentOf } from "@/lib/health";
import PlataformaAdmin from "./plataforma";

type Category = { id: string; name: string; icon: string; productCount: number };
type Product = {
  id: string;
  name: string;
  slug: string;
  description: string;
  priceInCents: number;
  costInCents: number | null;
  imageUrls: string;
  promotionPercent: number;
  stock: number;
  minStock: number;
  badge: string;
  icon: string;
  active: boolean;
  categoryId: string;
  category: { name: string };
};
type OrderItem = { productName: string; quantity: number; unitPriceInCents: number };
type Customer = { id: string; name: string; email: string; phone: string; createdAt: string };
type Order = {
  id: string;
  status: string;
  isTest: boolean;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  postalCode: string;
  address: string;
  addressNumber: string;
  neighborhood: string;
  deliveryReference: string;
  city: string;
  state: string;
  shippingMethod: string;
  shippingPending: boolean;
  paymentMethod: string;
  cashChangeForInCents: number;
  subtotalInCents: number;
  shippingInCents: number;
  discountInCents: number;
  totalInCents: number;
  items: OrderItem[];
  createdAt: string;
};
type SalesDashboard = {
  periodLabel: string;
  startDate: string;
  endDate: string;
  revenueInCents: number;
  orderCount: number;
  grossProfitInCents: number | null;
  grossMarginPercent: number | null;
  totalCostInCents: number | null;
  missingCostQuantity: number;
  activeProducts: number;
  lowStock: number;
  productsSold: {
    productId: string | null;
    name: string;
    quantitySold: number;
    revenueInCents: number;
    costInCents: number | null;
    grossProfitInCents: number | null;
    grossMarginPercent: number | null;
    missingCostQuantity: number;
  }[];
  days: { date: string; label: string; revenueInCents: number; orderCount: number }[];
};
type StoreSettings = {
  name: string;
  legalName: string;
  document: string;
  email: string;
  phone: string;
  whatsapp: string;
  postalCode: string;
  address: string;
  city: string;
  state: string;
  instagram: string;
  // Cálculo automático do frete por distância (Entregas).
  deliveryFormulaEnabled?: boolean;
  deliveryOriginAddress?: string | null;
  deliveryOriginPostalCode?: string | null;
  vehicleConsumptionKmPerLiter?: number | null;
  fuelPriceInCents?: number | null;
  deliveryRoundTrip?: boolean;
  deliveryFixedFeeInCents?: number;
  deliveryMarginPercent?: number;
  deliveryMinimumFeeInCents?: number;
  deliveryRoundingInCents?: number;
};
type DeliveryZone = {
  id: string;
  name: string;
  neighborhood: string | null;
  // Legado: faixa de CEP das zonas antigas (fallback na cotação).
  postalCodeStart: string | null;
  postalCodeEnd: string | null;
  /** Distância de ida da loja ao bairro (km); null no cadastro antigo. */
  distanceKm: number | null;
  priceInCents: number;
  active: boolean;
};
type AdminSection = "dashboard" | "products" | "inventory" | "orders" | "delivery" | "customers" | "revenue" | "company" | "health" | "plataforma";
type HealthData = {
  capturedAt: string;
  latencyMs: number;
  database: {
    status: string; name: string; sizeBytes: number | null; serverStartedAt: string | null;
    maxConnections: number;
    connections: { total: number | null; active: number | null; idle: number | null };
    cacheHitPercent: number | null; transactionsCommitted: number | null;
    transactionsRolledBack: number | null; statsResetAt: string | null;
  };
  records: { categories: number; products: number; orders: number; customers: number; deliveryZones: number };
  tables: { name: string; totalBytes: number | null; tableBytes: number | null; indexBytes: number | null; estimatedRows: number | null }[];
  supabaseUsage:
    | { status: "not_configured"; missing: string[] }
    | { status: "error"; httpStatus: number | null; message: string }
    | { status: "ok"; meters: { name: string; value: number; unit: string | null }[] };
};
type ProductForm = {
  name: string;
  slug: string;
  description: string;
  price: string;
  cost: string;
  imageUrls: string;
  stock: string;
  minStock: string;
  badge: string;
  icon: string;
  categoryId: string;
  active: boolean;
};

const emptyProduct: ProductForm = {
  name: "",
  slug: "",
  description: "",
  price: "",
  cost: "",
  imageUrls: "",
  stock: "0",
  minStock: "5",
  badge: "",
  icon: "📦",
  categoryId: "",
  active: true,
};
const emptySettings: StoreSettings = {
  name: "Rachid Head Shop",
  legalName: "",
  document: "",
  email: "",
  phone: "",
  whatsapp: "",
  postalCode: "",
  address: "",
  city: "Fortaleza",
  state: "CE",
  instagram: "",
  deliveryFormulaEnabled: false,
  deliveryOriginAddress: ORIGEM_ENTREGA_PADRAO.address,
  deliveryOriginPostalCode: "60191-365",
  vehicleConsumptionKmPerLiter: null,
  fuelPriceInCents: null,
  deliveryRoundTrip: true,
  deliveryFixedFeeInCents: 0,
  deliveryMarginPercent: 0,
  deliveryMinimumFeeInCents: 0,
  deliveryRoundingInCents: 50,
};
const emptyZone = { id: "", name: "", distance: "", price: "", active: true };
const maxProductImageSize = 4 * 1024 * 1024;
const allowedProductImageTypes = ["image/jpeg", "image/png", "image/webp", "image/avif"];

const orderStatuses = [
  ["pendente", "Pendente"],
  ["confirmado", "Confirmado"],
  ["em_preparacao", "Em preparação"],
  ["enviado", "Enviado"],
  ["concluido", "Concluído"],
  ["cancelado", "Cancelado"],
] as const;

const money = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

function slugify(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function requestJson(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = await response.json();
  if (!response.ok) throw new Error(data.erro || "Não foi possível concluir a solicitação.");
  return data;
}

async function prepareProductImage(file: File) {
  if (allowedProductImageTypes.includes(file.type) && file.size <= maxProductImageSize) {
    return file;
  }
  if (!file.type.startsWith("image/")) {
    throw new Error(`O arquivo "${file.name}" não é uma imagem válida.`);
  }

  let image: CanvasImageSource;
  let imageWidth: number;
  let imageHeight: number;
  let bitmap: ImageBitmap | undefined;
  let objectUrl: string | undefined;
  try {
    if (typeof createImageBitmap === "function") {
      bitmap = await createImageBitmap(file);
      image = bitmap;
      imageWidth = bitmap.width;
      imageHeight = bitmap.height;
    } else {
      const sourceUrl = URL.createObjectURL(file);
      objectUrl = sourceUrl;
      const element = new Image();
      await new Promise<void>((resolve, reject) => {
        element.onload = () => resolve();
        element.onerror = () => reject(new Error("Unsupported image format"));
        element.src = sourceUrl;
      });
      image = element;
      imageWidth = element.naturalWidth;
      imageHeight = element.naturalHeight;
    }
  } catch {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    throw new Error(`Não foi possível processar "${file.name}". Escolha uma imagem JPEG, PNG, WebP ou AVIF.`);
  }

  try {
    const maxDimension = 2048;
    let scale = Math.min(1, maxDimension / Math.max(imageWidth, imageHeight));
    let blob: Blob | null = null;
    while (scale >= 0.25) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(imageWidth * scale));
      canvas.height = Math.max(1, Math.round(imageHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Não foi possível preparar a imagem neste dispositivo.");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      for (const quality of [0.88, 0.72, 0.56]) {
        blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= maxProductImageSize) break;
      }
      if (blob && blob.size <= maxProductImageSize) break;
      scale *= 0.75;
    }

    if (!blob || blob.size > maxProductImageSize) {
      throw new Error(`A imagem "${file.name}" não pôde ser reduzida para até 4 MB.`);
    }
    const baseName = file.name.replace(/\.[^.]+$/, "") || "imagem";
    return new File([blob], `${baseName}.jpg`, { type: "image/jpeg", lastModified: file.lastModified });
  } finally {
    bitmap?.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export default function AdminPage() {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [password, setPassword] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerCursor, setCustomerCursor] = useState<string | null>(null);
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [exportingCustomers, setExportingCustomers] = useState(false);
  const [section, setSection] = useState<AdminSection>("dashboard");
  const [sales, setSales] = useState<SalesDashboard | null>(null);
  const [salesQuery, setSalesQuery] = useState("days=7");
  const [settings, setSettings] = useState<StoreSettings>(emptySettings);
  const [deliveryZones, setDeliveryZones] = useState<DeliveryZone[]>([]);
  const [zoneForm, setZoneForm] = useState(emptyZone);
  const [zoneFormOpen, setZoneFormOpen] = useState(false);
  const [bulkNeighborhoods, setBulkNeighborhoods] = useState("");
  const [bulkDistance, setBulkDistance] = useState("");
  const [exemploDistanciaKm, setExemploDistanciaKm] = useState("10");
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [orderCategoryFilter, setOrderCategoryFilter] = useState<"all" | "regular" | "test">("all");
  const [form, setForm] = useState<ProductForm>(emptyProduct);
  const [editingId, setEditingId] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [categoryFormOpen, setCategoryFormOpen] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [categoryIcon, setCategoryIcon] = useState("📦");
  const productFormRef = useRef<HTMLFormElement>(null);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [promotionProduct, setPromotionProduct] = useState<Product | null>(null);
  const [promotionValue, setPromotionValue] = useState("10");
  const [health, setHealth] = useState<HealthData | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [healthError, setHealthError] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const results = await Promise.allSettled([
        requestJson("/api/admin/produtos"),
        requestJson("/api/admin/pedidos"),
        requestJson("/api/admin/empresa"),
        requestJson("/api/admin/zonas-entrega"),
      ]);

      if (results[0].status === "fulfilled") {
        setCategories(results[0].value.categories);
        setProducts(results[0].value.products);
      }
      if (results[1].status === "fulfilled") {
        setOrders(results[1].value.orders);
      }
      if (results[2].status === "fulfilled") {
        setSettings(results[2].value.settings);
      }
      if (results[3].status === "fulfilled") {
        setDeliveryZones(results[3].value.zones);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar o painel.");
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshAlerts = useCallback(async () => {
    try {
      const [productsData, ordersData] = await Promise.all([
        requestJson("/api/admin/produtos"),
        requestJson("/api/admin/pedidos"),
      ]);
      setProducts(productsData.products);
      setOrders(ordersData.orders);
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : "Não foi possível atualizar as notificações.");
    }
  }, []);

  const loadSales = useCallback(async () => {
    try {
      setSales(await requestJson(`/api/admin/dashboard?${salesQuery}`));
    } catch (salesError) {
      setError(salesError instanceof Error ? salesError.message : "Não foi possível carregar a receita.");
    }
  }, [salesQuery]);

  const loadCustomers = useCallback(async (query: string, cursor?: string, append = false) => {
    setLoadingCustomers(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (cursor) params.set("cursor", cursor);
      const data = await requestJson(`/api/admin/clientes?${params.toString()}`);
      setCustomers((current) => append ? [...current, ...data.customers] : data.customers);
      setCustomerCursor(data.nextCursor);
    } catch (customerError) {
      setError(customerError instanceof Error ? customerError.message : "Não foi possível carregar os clientes.");
    } finally {
      setLoadingCustomers(false);
    }
  }, []);

  const loadHealth = useCallback(async () => {
    setLoadingHealth(true);
    setHealthError("");
    try {
      setHealth(await requestJson("/api/admin/health"));
    } catch (healthLoadError) {
      setHealthError(healthLoadError instanceof Error ? healthLoadError.message : "Não foi possível ler a saúde do banco.");
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  async function exportCustomers() {
    setExportingCustomers(true);
    setError("");
    try {
      const allCustomers: Customer[] = [];
      let cursor: string | null = null;
      do {
        const params = new URLSearchParams();
        if (customerQuery) params.set("q", customerQuery);
        if (cursor) params.set("cursor", cursor);
        const data = await requestJson(`/api/admin/clientes?${params.toString()}`);
        allCustomers.push(...data.customers);
        cursor = data.nextCursor;
      } while (cursor);

      const csvCell = (value: string) => {
        const safeValue = /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
        return `"${safeValue.replace(/"/g, '""')}"`;
      };
      const rows = [
        ["Nome", "E-mail", "Telefone", "Cadastro em"],
        ...allCustomers.map((customer) => [
          customer.name,
          customer.email,
          customer.phone,
          new Date(customer.createdAt).toLocaleDateString("pt-BR"),
        ]),
      ];
      const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(";")).join("\r\n")}`;
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "clientes-rachid-head-shop.csv";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Não foi possível exportar os clientes.");
    } finally {
      setExportingCustomers(false);
    }
  }

  useEffect(() => {
    requestJson("/api/admin/auth")
      .then(async (data) => {
        setConfigured(data.configured);
        setAuthenticated(data.authenticated);
        if (data.authenticated) await loadDashboard();
      })
      .catch((authError: unknown) => {
        setError(authError instanceof Error ? authError.message : "Não foi possível verificar o acesso.");
      })
      .finally(() => setInitializing(false));
  }, [loadDashboard]);

  useEffect(() => {
    if (authenticated) void loadSales();
  }, [authenticated, loadSales]);

  useEffect(() => {
    if (!authenticated) return;
    const refreshVisibleAlerts = () => {
      if (document.visibilityState === "visible") void refreshAlerts();
    };
    const interval = window.setInterval(refreshVisibleAlerts, 30_000);
    document.addEventListener("visibilitychange", refreshVisibleAlerts);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshVisibleAlerts);
    };
  }, [authenticated, refreshAlerts]);

  useEffect(() => {
    if (authenticated && section === "customers") void loadCustomers(customerQuery);
  }, [authenticated, customerQuery, loadCustomers, section]);


  useEffect(() => {
    if (!formOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    productFormRef.current?.querySelector<HTMLInputElement>("input:not([type='checkbox'])")?.focus({ preventScroll: true });
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFormOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [formOpen]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await requestJson("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      setPassword("");
      setAuthenticated(true);
      await loadDashboard();
      await loadSales();
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Não foi possível entrar.");
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    setError("");
    try {
      await requestJson("/api/admin/auth", { method: "DELETE" });
      setAuthenticated(false);
      setProducts([]);
      setSelectedProductIds([]);
      setSelectedCategoryIds([]);
      setOrders([]);
      setCustomers([]);
      setCustomerCursor(null);
      setSales(null);
      setSelectedOrder(null);
      setPromotionProduct(null);
      setDeliveryZones([]);
    } catch (logoutError) {
      setError(logoutError instanceof Error ? logoutError.message : "Não foi possível sair.");
    }
  }

  function startCreate() {
    setEditingId("");
    setForm({ ...emptyProduct, categoryId: categories[0]?.id ?? "" });
    setFormOpen(true);
    setCategoryFormOpen(categories.length === 0);
    setCategoryName("");
    setCategoryIcon("📦");
    setError("");
    setNotice("");
  }

  function startEdit(product: Product) {
    setEditingId(product.id);
    setCategoryFormOpen(false);
    setForm({
      name: product.name,
      slug: product.slug,
      description: product.description,
      price: (product.priceInCents / 100).toFixed(2),
      cost: product.costInCents === null ? "" : (product.costInCents / 100).toFixed(2),
      imageUrls: product.imageUrls,
      stock: String(product.stock),
      minStock: String(product.minStock),
      badge: product.badge,
      icon: product.icon,
      categoryId: product.categoryId,
      active: product.active,
    });
    setFormOpen(true);
    setError("");
    setNotice("");
  }

  async function uploadProductImages(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (!files.length) return;

    const currentImages = form.imageUrls.split(/\r?\n/).map((url) => url.trim()).filter(Boolean);
    if (currentImages.length + files.length > 10) {
      setError("Cada produto pode ter no máximo 10 imagens.");
      return;
    }

    setUploadingImages(true);
    setError("");
    setNotice("");
    let uploadedCount = 0;
    try {
      for (const file of files) {
        const preparedFile = await prepareProductImage(file);
        const body = new FormData();
        body.set("file", preparedFile);
        const data = await requestJson("/api/admin/imagens", { method: "POST", body });
        setForm((current) => ({
          ...current,
          imageUrls: [...current.imageUrls.split(/\r?\n/).map((url) => url.trim()).filter(Boolean), data.imageUrl].join("\n"),
        }));
        uploadedCount += 1;
      }
      setNotice(`${uploadedCount} imagem(ns) enviada(s). Salve o produto para publicar as alterações.`);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Não foi possível enviar as imagens.");
    } finally {
      setUploadingImages(false);
    }
  }

  function removeProductImage(imageUrl: string) {
    setForm((current) => ({
      ...current,
      imageUrls: current.imageUrls.split(/\r?\n/).map((url) => url.trim()).filter((url) => url && url !== imageUrl).join("\n"),
    }));
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    const body = {
      ...form,
      slug: form.slug || slugify(form.name),
      price: Number(form.price.replace(",", ".")),
      cost: form.cost.trim() ? Number(form.cost.replace(",", ".")) : null,
      stock: Number(form.stock),
      minStock: Number(form.minStock),
    };
    try {
      await requestJson(editingId ? `/api/admin/produtos/${editingId}` : "/api/admin/produtos", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setFormOpen(false);
      setNotice(editingId ? "Produto atualizado." : "Produto cadastrado.");
      await Promise.all([loadDashboard(), loadSales()]);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar o produto.");
    } finally {
      setLoading(false);
    }
  }

  async function createCategory() {
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const data = await requestJson("/api/admin/categorias", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: categoryName, icon: categoryIcon }),
      });
      setCategories((current) => {
        const byId = new Map(current.map((category) => [category.id, category]));
        byId.set(data.category.id, data.category);
        return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      });
      setForm((current) => ({ ...current, categoryId: data.category.id }));
      setCategoryName("");
      setCategoryIcon("📦");
      setCategoryFormOpen(false);
      setNotice(data.created ? "Categoria cadastrada e selecionada." : "Essa categoria já existia e foi selecionada.");
    } catch (categoryError) {
      setError(categoryError instanceof Error ? categoryError.message : "Não foi possível cadastrar a categoria.");
    } finally {
      setLoading(false);
    }
  }

  async function toggleProduct(product: Product) {
    setLoading(true);
    setError("");
    setNotice("");
    try {
      await requestJson(`/api/admin/produtos/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: product.name,
          slug: product.slug,
          description: product.description,
          price: product.priceInCents / 100,
          cost: product.costInCents === null ? null : product.costInCents / 100,
          imageUrls: product.imageUrls,
          stock: product.stock,
          minStock: product.minStock,
          badge: product.badge,
          icon: product.icon,
          categoryId: product.categoryId,
          active: !product.active,
        }),
      });

      setNotice(product.active ? "Produto desativado e removido da loja." : "Produto ativado e publicado na loja.");
      await Promise.all([loadDashboard(), loadSales()]);
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : "Não foi possível alterar o produto.");
    } finally {
      setLoading(false);
    }
  }

  async function deleteProduct(product: Product) {
    if (!window.confirm(`Excluir "${product.name}" permanentemente? Esta ação não pode ser desfeita.`)) return;

    setLoading(true);
    setError("");
    setNotice("");
    try {
      await requestJson(`/api/admin/produtos/${product.id}`, { method: "DELETE" });
      setSelectedProductIds((current) => current.filter((id) => id !== product.id));
      if (editingId === product.id) {
        setFormOpen(false);
        setEditingId("");
      }
      setNotice("Produto excluído.");
      await Promise.all([loadDashboard(), loadSales()]);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Não foi possível excluir o produto.");
    } finally {
      setLoading(false);
    }
  }

  async function deleteSelectedProducts() {
    if (selectedProductIds.length < 2) return;
    if (!window.confirm(`Excluir todos os ${selectedProductIds.length} produtos selecionados permanentemente? Esta ação não pode ser desfeita.`)) return;

    setLoading(true);
    setError("");
    setNotice("");
    try {
      const data = await requestJson("/api/admin/produtos", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedProductIds }),
      });
      const deletedCount: number = data.deletedCount;
      setSelectedProductIds([]);
      if (editingId && selectedProductIds.includes(editingId)) {
        setFormOpen(false);
        setEditingId("");
      }
      setNotice(`${deletedCount} de ${selectedProductIds.length} produto(s) selecionado(s) excluído(s).`);
      await Promise.all([loadDashboard(), loadSales()]);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Não foi possível excluir os produtos selecionados.");
    } finally {
      setLoading(false);
    }
  }

  async function deleteCategory(category: Category) {
    if (category.productCount > 0) {
      setError("Mova ou exclua os produtos desta categoria antes de removê-la.");
      return;
    }
    if (!window.confirm(`Excluir a categoria "${category.name}" permanentemente?`)) return;

    setLoading(true);
    setError("");
    setNotice("");
    try {
      await requestJson(`/api/admin/categorias/${category.id}`, { method: "DELETE" });
      setCategories((current) => current.filter((item) => item.id !== category.id));
      setSelectedCategoryIds((current) => current.filter((id) => id !== category.id));
      setForm((current) => ({
        ...current,
        categoryId: current.categoryId === category.id
          ? categories.find((item) => item.id !== category.id)?.id ?? ""
          : current.categoryId,
      }));
      setNotice("Categoria excluída.");
    } catch (deleteError) {
      const message = deleteError instanceof Error ? deleteError.message : "Não foi possível excluir a categoria.";
      await loadDashboard();
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  async function deleteSelectedCategories() {
    if (selectedCategoryIds.length < 2) return;
    if (categories.some((category) => selectedCategoryIds.includes(category.id) && category.productCount > 0)) {
      setError("Remova da seleção as categorias que ainda têm produtos.");
      return;
    }
    if (!window.confirm(`Excluir todas as ${selectedCategoryIds.length} categorias selecionadas permanentemente? Esta ação não pode ser desfeita.`)) return;

    setLoading(true);
    setError("");
    setNotice("");
    try {
      const data = await requestJson("/api/admin/categorias", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedCategoryIds }),
      });
      const deletedCategoryIds = selectedCategoryIds;
      const remainingCategories = categories.filter((category) => !deletedCategoryIds.includes(category.id));
      const deletedCount: number = data.deletedCount;
      setCategories(remainingCategories);
      setSelectedCategoryIds([]);
      setForm((current) => ({
        ...current,
        categoryId: deletedCategoryIds.includes(current.categoryId)
          ? remainingCategories[0]?.id ?? ""
          : current.categoryId,
      }));
      setNotice(`${deletedCount} de ${deletedCategoryIds.length} categoria(s) selecionada(s) excluída(s).`);
    } catch (deleteError) {
      const message = deleteError instanceof Error ? deleteError.message : "Não foi possível excluir as categorias selecionadas.";
      await loadDashboard();
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  async function updateOrderStatus(order: Order, status: string) {
    setError("");
    setNotice("");
    try {
      await requestJson("/api/admin/pedidos", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id, status }),
      });
      setOrders((current) => current.map((item) => item.id === order.id ? { ...item, status } : item));
      setSelectedOrder((current) => current?.id === order.id ? { ...current, status } : current);
      setNotice(`Status do pedido ${order.id.slice(-8)} atualizado.`);
      await Promise.all([loadDashboard(), loadSales()]);
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "Não foi possível atualizar o pedido.");
    }
  }

  async function updateOrderTestCategory(order: Order, isTest: boolean) {
    const action = isTest ? "marcar este pedido como teste" : "remover a categoria de teste deste pedido";
    if (!window.confirm(`Confirmar ${action}? ${isTest ? "Pedidos de teste podem ser excluídos permanentemente." : "O pedido ficará protegido contra exclusão."}`)) return;

    setError("");
    setNotice("");
    try {
      await requestJson("/api/admin/pedidos", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id, isTest }),
      });
      setOrders((current) => current.map((item) => item.id === order.id ? { ...item, isTest } : item));
      setSelectedOrder((current) => current?.id === order.id ? { ...current, isTest } : current);
      setNotice(isTest ? "Pedido marcado como teste." : "Categoria de teste removida; pedido preservado.");
      await loadSales();
    } catch (categoryError) {
      setError(categoryError instanceof Error ? categoryError.message : "Não foi possível alterar a categoria do pedido.");
    }
  }

  async function deleteTestOrder(order: Order) {
    if (!order.isTest) {
      setError("Somente pedidos da categoria Teste podem ser excluídos.");
      return;
    }
    if (!window.confirm(`Excluir o pedido de teste #${order.id.slice(-8).toUpperCase()} permanentemente? Esta ação não pode ser desfeita.`)) return;

    setError("");
    setNotice("");
    try {
      await requestJson("/api/admin/pedidos", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id }),
      });
      setOrders((current) => current.filter((item) => item.id !== order.id));
      setSelectedOrder((current) => current?.id === order.id ? null : current);
      setNotice("Pedido de teste excluído; o estoque reservado foi restaurado quando aplicável.");
      await loadSales();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Não foi possível excluir o pedido de teste.");
    }
  }

  async function saveCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const data = await requestJson("/api/admin/empresa", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      setSettings(data.settings);
      setNotice("Dados da empresa salvos.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar os dados.");
    } finally {
      setLoading(false);
    }
  }

  async function saveDeliveryFormula() {
    if (settings.deliveryFormulaEnabled &&
      (!settings.vehicleConsumptionKmPerLiter || !settings.fuelPriceInCents)) {
      setError("Para ativar o cálculo automático, preencha o consumo do veículo (km/L) e o preço do combustível (R$/L).");
      return;
    }
    setLoading(true);
    setError("");
    setNotice("");
    try {
      const data = await requestJson("/api/admin/empresa", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...settings,
          deliveryOriginAddress: settings.deliveryOriginAddress || ORIGEM_ENTREGA_PADRAO.address,
          deliveryOriginPostalCode: settings.deliveryOriginPostalCode || "60191-365",
        }),
      });
      setSettings(data.settings);
      setNotice("Cálculo do frete salvo.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Não foi possível salvar o cálculo do frete.");
    } finally {
      setLoading(false);
    }
  }

  function startZoneEdit(zone?: DeliveryZone) {
    setZoneFormOpen(true);
    setError("");
    setNotice("");
    setZoneForm(zone ? {
      id: zone.id,
      name: zone.name,
      // Cadastro antigo sem distância: campo vazio para ele preencher,
      // sem inventar distância a partir do preço. price guarda a reserva.
      distance: zone.distanceKm !== null && zone.distanceKm !== undefined
        ? String(zone.distanceKm).replace(".", ",")
        : "",
      price: (zone.priceInCents / 100).toFixed(2),
      active: zone.active,
    } : { ...emptyZone });
  }

  async function saveZone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    const distanciaTexto = zoneForm.distance.trim().replace(",", ".");
    const distanceKm = distanciaTexto === "" ? null : Number(distanciaTexto);
    if (distanceKm !== null && (!Number.isFinite(distanceKm) || distanceKm < 0 || distanceKm > 200)) {
      setError("Informe a distância da loja até o bairro, entre 0 e 200 km.");
      setLoading(false);
      return;
    }
    const body = {
      id: zoneForm.id || undefined,
      zone: {
        name: zoneForm.name,
        distanceKm,
        // Sem distância, manda a reserva antiga; com distância, o valor
        // sai da fórmula no servidor.
        ...(distanceKm === null && zoneForm.price
          ? { price: Number(zoneForm.price.replace(",", ".")) }
          : {}),
        active: zoneForm.active,
      },
    };
    try {
      await requestJson("/api/admin/zonas-entrega", {
        method: zoneForm.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(zoneForm.id ? body : body.zone),
      });
      setZoneFormOpen(false);
      setNotice(zoneForm.id ? "Bairro atualizado." : "Bairro cadastrado.");
      await loadDashboard();
    } catch (zoneError) {
      setError(zoneError instanceof Error ? zoneError.message : "Não foi possível salvar o bairro de entrega.");
    } finally {
      setLoading(false);
    }
  }

  async function toggleZone(zone: DeliveryZone) {
    setLoading(true);
    setError("");
    setNotice("");
    try {
      await requestJson("/api/admin/zonas-entrega", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: zone.id,
          zone: {
            name: zone.name,
            distanceKm: zone.distanceKm ?? null,
            price: zone.priceInCents / 100,
            active: !zone.active,
          },
        }),
      });
      setNotice(zone.active ? "Bairro desativado." : "Bairro ativado.");
      await loadDashboard();
    } catch (zoneError) {
      setError(zoneError instanceof Error ? zoneError.message : "Não foi possível atualizar o bairro.");
    } finally {
      setLoading(false);
    }
  }

  async function saveBulkNeighborhoods(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const names = [...new Set(
      bulkNeighborhoods.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
    )];
    const distanceKm = Number(bulkDistance.replace(",", "."));
    if (names.length === 0) {
      setError("Cole pelo menos um bairro, um por linha.");
      return;
    }
    if (!Number.isFinite(distanceKm) || distanceKm < 0 || distanceKm > 200) {
      setError("Informe a distância padrão da loja até esses bairros, entre 0 e 200 km.");
      return;
    }
    setLoading(true);
    setError("");
    setNotice("");
    let created = 0;
    let skipped = 0;
    for (const name of names) {
      try {
        await requestJson("/api/admin/zonas-entrega", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, distanceKm, active: true }),
        });
        created += 1;
      } catch {
        // Duplicado ou inválido: ignora e segue para o próximo da lista.
        skipped += 1;
      }
    }
    setLoading(false);
    setBulkNeighborhoods("");
    setNotice(
      `${created} ${created === 1 ? "bairro cadastrado" : "bairros cadastrados"}` +
      (skipped > 0 ? `; ${skipped} ignorado(s) por já existir(em) ou ser(em) inválido(s).` : "."),
    );
    await loadDashboard();
  }

  function statusLabel(status: string) {
    return orderStatuses.find(([value]) => value === status)?.[1] ?? status;
  }

  function orderCard(order: Order) {
    return (
      <article className="admin-order-card" key={order.id}>
        <div className="admin-order-heading">
          <div><span className="admin-order-id">Pedido #{order.id.slice(-8).toUpperCase()}</span><p>{new Date(order.createdAt).toLocaleString("pt-BR")}</p></div>
          <strong>{money(order.totalInCents)}</strong>
        </div>
        <div className="admin-order-summary">
          <span>{order.customerName}</span>
          <span>{order.city} — {order.state}</span>
          <span>{order.items.reduce((sum, item) => sum + item.quantity, 0)} itens</span>
          <span className="admin-order-badge">{order.isTest ? "Teste" : "Pedido"}</span>
          <span className={`admin-order-badge status-${order.status}`}>{statusLabel(order.status)}</span>
        </div>
        <div className="admin-order-actions">
          <button className="button button-outline" onClick={() => setSelectedOrder(order)}>Ver detalhes</button>
          {order.isTest ? <button className="button button-quiet" onClick={() => void deleteTestOrder(order)}>Excluir teste</button> : null}
          <label className="admin-order-status">Status
            <select value={order.status} onChange={(event) => void updateOrderStatus(order, event.target.value)}>
              {!orderStatuses.some(([value]) => value === order.status) ? <option value={order.status}>{order.status}</option> : null}
              {orderStatuses.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </label>
        </div>
      </article>
    );
  }

  const shoppingListProducts = products.filter((product) => product.active && product.stock <= product.minStock);
  const productsForSection = section === "inventory" ? shoppingListProducts : products;
  const pendingOrders = orders.filter((order) => !order.isTest && order.status === "pendente");
  const visibleOrders = orders.filter((order) => (
    orderCategoryFilter === "all" ||
    (orderCategoryFilter === "test" ? order.isTest : !order.isTest)
  ));

  if (initializing) {
    return <main className="admin-screen"><p className="admin-muted">Verificando acesso...</p></main>;
  }

  if (!authenticated) {
    return (
      <main className="admin-screen">
        <section className="admin-login">
          <Link className="admin-back-link" href="/">← Voltar à loja</Link>
          <div className="admin-brand-mark">R</div>
          <span className="eyebrow">RACHID HEAD SHOP</span>
          <h1>Área administrativa</h1>
          {!configured ? (
            <div className="admin-alert admin-alert-error">
              A área administrativa ainda não está configurada. Defina <code>ADMIN_PASSWORD</code> e <code>ADMIN_SESSION_SECRET</code> nas variáveis do servidor.
            </div>
          ) : (
            <form className="admin-login-form" onSubmit={login}>
              <label htmlFor="admin-password">Senha administrativa</label>
              <input
                autoComplete="current-password"
                id="admin-password"
                type="password"
                minLength={12}
                maxLength={256}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              {error ? <p className="admin-alert admin-alert-error">{error}</p> : null}
              <button className="button button-primary" disabled={loading}>
                {loading ? "Entrando..." : "Entrar"}
              </button>
            </form>
          )}
        </section>
      </main>
    );
  }

  const bairrosAtivos = deliveryZones.filter((zone) => zone.active);
  const parametrosFormulaProntos = Boolean(
    settings.vehicleConsumptionKmPerLiter && settings.fuelPriceInCents,
  );
  const valorCalculado = (distanciaKm: number | null | undefined) =>
    parametrosFormulaProntos && distanciaKm !== null && distanciaKm !== undefined
      ? calcularFrete({
          distanciaKm,
          consumoKmPorLitro: settings.vehicleConsumptionKmPerLiter as number,
          precoCombustivelCentavos: settings.fuelPriceInCents as number,
          idaEVolta: settings.deliveryRoundTrip ?? true,
          taxaFixaCentavos: settings.deliveryFixedFeeInCents ?? 0,
          margemPercentual: settings.deliveryMarginPercent ?? 0,
          minimoCentavos: settings.deliveryMinimumFeeInCents ?? 0,
          arredondamentoCentavos: settings.deliveryRoundingInCents ?? 50,
        })
      : null;
  const distanciaFormKm = zoneForm.distance.trim() === ""
    ? null
    : Number(zoneForm.distance.trim().replace(",", "."));
  const valorFormCalculado = distanciaFormKm !== null && Number.isFinite(distanciaFormKm)
    ? valorCalculado(distanciaFormKm)
    : null;
  const exemploFrete = settings.vehicleConsumptionKmPerLiter && settings.fuelPriceInCents
    ? calcularFrete({
        distanciaKm: Number(exemploDistanciaKm.replace(",", ".")) || 0,
        consumoKmPorLitro: settings.vehicleConsumptionKmPerLiter,
        precoCombustivelCentavos: settings.fuelPriceInCents,
        idaEVolta: settings.deliveryRoundTrip ?? true,
        taxaFixaCentavos: settings.deliveryFixedFeeInCents ?? 0,
        margemPercentual: settings.deliveryMarginPercent ?? 0,
        minimoCentavos: settings.deliveryMinimumFeeInCents ?? 0,
        arredondamentoCentavos: settings.deliveryRoundingInCents ?? 50,
      })
    : null;

  return (
    <main className="admin-screen admin-dashboard">
      <header className="admin-header">
        <Link className="brand" href="/"><span className="brand-mark">R</span><span>RACHID<small>ADMINISTRAÇÃO</small></span></Link>
        <div className="admin-header-actions">
          <Link className="button button-outline" href="/">Ver loja</Link>
          <button className="button button-quiet" onClick={logout}>Sair</button>
        </div>
      </header>

      <div className="admin-layout">
        <aside className="admin-sidebar" aria-label="Navegação administrativa">
          <span className="admin-sidebar-label">LOJA</span>
          {([
            ["dashboard", "◫", "Visão geral"],
            ["orders", "▤", "Pedidos"],
            ["customers", "♙", "Clientes"],
            ["products", "◈", "Produtos"],
            ["inventory", "▦", "Lista de compras"],
            ["delivery", "⌖", "Entregas"],
            ["revenue", "↗", "Receita"],
            ["company", "⚙", "Dados da empresa"],
            ["health", "♥", "Health"],
            ["plataforma", "⬡", "Plataforma"],
          ] as const).map(([id, icon, label]) => (
            <button
              key={id}
              className={`admin-nav-item ${section === id ? "active" : ""}`}
              onClick={() => { setSection(id); setFormOpen(false); setError(""); setNotice(""); if (id === "health") void loadHealth(); if (id === "plataforma" && customers.length === 0) void loadCustomers(""); }}
            >
              <span aria-hidden="true">{icon}</span>{label}
              {id === "orders" && pendingOrders.length > 0 ? <small>{pendingOrders.length}</small> : null}
              {id === "inventory" && shoppingListProducts.length > 0 ? <small>{shoppingListProducts.length}</small> : null}
            </button>
          ))}
          <div className="admin-sidebar-footer"><span className="admin-sidebar-dot" /> Loja online</div>
        </aside>

        <section className="admin-content">
          <div className="admin-title-row">
            <div><span className="eyebrow">PAINEL DA LOJA</span><h1>{({
              dashboard: "Visão geral",
              products: "Produtos",
              inventory: "Lista de compras",
              orders: "Pedidos",
              customers: "Clientes",
              delivery: "Entregas",
              revenue: "Receita",
              company: "Dados da empresa",
              health: "Health",
              plataforma: "Plataforma",
            } satisfies Record<AdminSection, string>)[section]}</h1></div>
            <button className="button button-outline" onClick={() => void Promise.all([loadDashboard(), loadSales(), ...(section === "customers" ? [loadCustomers(customerQuery)] : []), ...(section === "health" ? [loadHealth()] : [])])} disabled={loading || loadingCustomers || loadingHealth}>Atualizar</button>
          </div>

        {error ? <div className="admin-alert admin-alert-error">{error}</div> : null}
        {notice ? <div className="admin-alert admin-alert-success">{notice}</div> : null}

        {section === "dashboard" ? (
          <section className="admin-section">
            <div className="admin-metric-grid">
              <article className="admin-metric-card"><span>Receita · {sales?.periodLabel ?? "período selecionado"}</span><strong>{money(sales?.revenueInCents ?? 0)}</strong><small>Pedidos registrados, sem cancelados e sem frete</small></article>
              <article className="admin-metric-card"><span>Lucro bruto estimado</span><strong>{sales?.grossProfitInCents === null || sales?.grossProfitInCents === undefined ? "Indisponível" : money(sales.grossProfitInCents)}</strong><small>{sales?.grossMarginPercent === null || sales?.grossMarginPercent === undefined ? `${sales?.missingCostQuantity ?? 0} item(ns) sem custo cadastrado` : `Margem de ${sales.grossMarginPercent}%`}</small></article>
              <article className="admin-metric-card"><span>Pedidos recebidos</span><strong>{sales?.orderCount ?? 0}</strong><small>{orders.filter((order) => !order.isTest && order.status === "pendente").length} aguardando confirmação</small></article>
              <article className="admin-metric-card"><span>Produtos ativos</span><strong>{sales?.activeProducts ?? products.filter((product) => product.active).length}</strong><small>{sales?.lowStock ?? 0} com estoque baixo</small></article>
            </div>
            <section className="admin-panel admin-notification-panel" aria-label="Notificações" aria-live="polite">
              <div className="admin-panel-heading">
                <div><h2>Notificações</h2><p>Pedidos novos e produtos que precisam de reposição.</p></div>
              </div>
              <div className="admin-notification-list">
                {pendingOrders.length > 0 ? (
                  <button type="button" className="admin-notification-link" onClick={() => setSection("orders")}>
                    <span aria-hidden="true">●</span>
                    <div><strong>{pendingOrders.length} pedido(s) aguardando confirmação</strong><small>Ver pedidos recebidos</small></div>
                    <b aria-hidden="true">→</b>
                  </button>
                ) : null}
                {shoppingListProducts.length > 0 ? (
                  <button type="button" className="admin-notification-link" onClick={() => setSection("inventory")}>
                    <span aria-hidden="true">▦</span>
                    <div><strong>{shoppingListProducts.length} produto(s) na lista de compras</strong><small>Estoque no mínimo configurado ou abaixo</small></div>
                    <b aria-hidden="true">→</b>
                  </button>
                ) : null}
                {pendingOrders.length === 0 && shoppingListProducts.length === 0 ? (
                  <p className="admin-muted">Nenhuma notificação no momento.</p>
                ) : null}
              </div>
            </section>
            <div className="admin-dashboard-grid">
              <section className="admin-panel">
                <div className="admin-panel-heading"><div><h2>Vendas · {sales?.periodLabel ?? "período selecionado"}</h2><p>Pedidos registrados, sem cancelados; valores sem frete.</p></div><button className="text-button" onClick={() => setSection("revenue")}>Ver receita →</button></div>
                <div className="admin-chart" role="img" aria-label={`Receita no período ${sales?.periodLabel ?? ""}`}>
                  {(sales?.days ?? []).map((day) => {
                    const max = Math.max(1, ...(sales?.days.map((entry) => entry.revenueInCents) ?? []));
                    const height = day.revenueInCents ? Math.max(6, Math.round(day.revenueInCents / max * 100)) : 3;
                    return <div className="admin-chart-day" key={day.date} aria-label={`${day.label}: ${money(day.revenueInCents)}`}><span>{day.revenueInCents ? money(day.revenueInCents) : ""}</span><div className="admin-chart-track"><i style={{ height: `${height}%` }} /></div><small>{day.label}</small></div>;
                  })}
                </div>
              </section>
              <section className="admin-panel admin-shortcuts">
                <div className="admin-panel-heading"><div><h2>Acesso rápido</h2><p>Atalhos para gerenciar a loja</p></div></div>
                <button onClick={() => { setSection("products"); startCreate(); }}><span>＋</span><div><strong>Cadastrar produto</strong><small>Adicione um item ao catálogo</small></div><b>→</b></button>
                <button onClick={() => setSection("delivery")}><span>⌖</span><div><strong>Acompanhar entregas</strong><small>Veja pedidos em andamento</small></div><b>→</b></button>
                <button onClick={() => setSection("company")}><span>⚙</span><div><strong>Dados da empresa</strong><small>Atualize os dados da loja</small></div><b>→</b></button>
              </section>
            </div>
          </section>
        ) : null}

        {section === "products" ? (
          <section className="admin-section">
            <div className="admin-toolbar">
              <button className="button button-primary" onClick={startCreate}>+ Novo produto</button>
              {selectedProductIds.length > 1 ? (
                <button className="button button-quiet" disabled={loading} onClick={() => void deleteSelectedProducts()}>
                  Excluir todos ({selectedProductIds.length})
                </button>
              ) : null}
            </div>

            <div className="admin-toolbar">
              <strong>Categorias</strong>
              {selectedCategoryIds.length > 1 ? (
                <button
                  className="button button-quiet"
                  disabled={loading || categories.some((category) => selectedCategoryIds.includes(category.id) && category.productCount > 0)}
                  onClick={() => void deleteSelectedCategories()}
                  title={categories.some((category) => selectedCategoryIds.includes(category.id) && category.productCount > 0)
                    ? "Remova da seleção as categorias que ainda têm produtos."
                    : undefined}
                >
                  Excluir todos ({selectedCategoryIds.length})
                </button>
              ) : null}
            </div>
            <div className="admin-table-wrapper">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th className="admin-table-selection">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todas as categorias"
                        checked={categories.length > 0 && categories.every((category) => selectedCategoryIds.includes(category.id))}
                        onChange={(event) => setSelectedCategoryIds(event.target.checked ? categories.map((category) => category.id) : [])}
                      />
                    </th>
                    <th>Categoria</th>
                    <th>Produtos</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((category) => (
                    <tr key={category.id}>
                      <td className="admin-table-selection">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar categoria ${category.name}`}
                          checked={selectedCategoryIds.includes(category.id)}
                          onChange={(event) => setSelectedCategoryIds((current) => (
                            event.target.checked
                              ? [...current, category.id]
                              : current.filter((id) => id !== category.id)
                          ))}
                        />
                      </td>
                      <td><strong>{category.icon} {category.name}</strong></td>
                      <td>{category.productCount}</td>
                      <td>
                        <button
                          className="button button-quiet"
                          disabled={loading}
                          onClick={() => void deleteCategory(category)}
                          title={category.productCount > 0 ? "Exclua ou mova os produtos antes." : undefined}
                        >
                          Excluir categoria
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {formOpen ? (
              <div
                className="admin-form-modal-backdrop"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) setFormOpen(false);
                }}
              >
              <form
                className="admin-form admin-product-dialog"
                onSubmit={saveProduct}
                ref={productFormRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="admin-product-form-title"
              >
                <div className="admin-form-header">
                  <h2 id="admin-product-form-title">{editingId ? "Editar produto" : "Novo produto"}</h2>
                  <button type="button" className="button button-quiet" onClick={() => setFormOpen(false)}>Fechar</button>
                </div>
                <div className="admin-form-grid">
                  <label>Nome
                    <input required value={form.name} onChange={(e) => {
                      const name = e.target.value;
                      setForm((c) => ({ ...c, name, slug: editingId ? c.slug : slugify(name) }));
                    }} />
                  </label>
                  <label>Slug
                    <input required value={form.slug} onChange={(e) => setForm((c) => ({ ...c, slug: slugify(e.target.value) }))} />
                  </label>
                  <label>Preço de venda (R$)
                    <input required placeholder="0,00" value={form.price} onChange={(e) => setForm((c) => ({ ...c, price: e.target.value }))} />
                  </label>
                  <label>Preço de custo (R$)
                    <input placeholder="Deixe vazio se desconhecido" value={form.cost} onChange={(e) => setForm((c) => ({ ...c, cost: e.target.value }))} />
                  </label>
                  <label>Estoque atual
                    <input type="number" min="0" required value={form.stock} onChange={(e) => setForm((c) => ({ ...c, stock: e.target.value }))} />
                  </label>
                  <label>Quantidade mínima
                    <input type="number" min="0" required value={form.minStock} onChange={(e) => setForm((c) => ({ ...c, minStock: e.target.value }))} />
                  </label>
                  <label>Categoria
                    <div className="admin-category-select-row">
                      <select required value={form.categoryId} onChange={(e) => setForm((c) => ({ ...c, categoryId: e.target.value }))}>
                        <option value="" disabled>Selecione...</option>
                        {categories.map((cat) => <option value={cat.id} key={cat.id}>{cat.icon} {cat.name}</option>)}
                      </select>
                      <button type="button" className="button button-outline" onClick={() => setCategoryFormOpen(!categoryFormOpen)}>+ Nova categoria</button>
                    </div>
                  </label>
                  <label>Ícone (emoji)
                    <input required maxLength={8} value={form.icon} onChange={(e) => setForm((c) => ({ ...c, icon: e.target.value }))} />
                  </label>
                  <label>Selo (opcional)
                    <input placeholder="NOVO, TOP..." value={form.badge} onChange={(e) => setForm((c) => ({ ...c, badge: e.target.value }))} />
                  </label>
                  <label className="admin-checkbox-label">
                    <input type="checkbox" checked={form.active} onChange={(e) => setForm((c) => ({ ...c, active: e.target.checked }))} />
                    Produto visível na loja
                  </label>
                </div>

                {categoryFormOpen ? (
                  <div className="admin-inline-box">
                    <h3>Nova categoria</h3>
                    <div className="admin-inline-grid">
                      <input placeholder="Nome da categoria" value={categoryName} onChange={(e) => setCategoryName(e.target.value)} />
                      <input placeholder="📦" maxLength={8} value={categoryIcon} onChange={(e) => setCategoryIcon(e.target.value)} />
                      <button type="button" className="button button-primary" onClick={createCategory} disabled={loading || !categoryName.trim()}>Criar</button>
                    </div>
                  </div>
                ) : null}

                <label>Descrição
                  <textarea rows={4} value={form.description} onChange={(e) => setForm((c) => ({ ...c, description: e.target.value }))} />
                </label>

                <div className="admin-images-section">
                  <label>Imagens do produto (URLs ou fotos da galeria)</label>
                  <input type="file" multiple accept="image/*" onChange={uploadProductImages} disabled={uploadingImages} />
                  <p className="admin-muted">Selecione fotos da galeria. Imagens grandes e formatos do celular são convertidos automaticamente.</p>
                  {uploadingImages ? <p className="admin-muted">Enviando imagens...</p> : null}
                  <textarea rows={3} placeholder="Cole as URLs das imagens (uma por linha)" value={form.imageUrls} onChange={(e) => setForm((c) => ({ ...c, imageUrls: e.target.value }))} />
                  {form.imageUrls.trim() ? (
                    <div className="admin-image-previews">
                      {form.imageUrls.split(/\r?\n/).map((url) => url.trim()).filter(Boolean).map((url) => (
                        <div className="admin-image-thumb" key={url}>
                          <img src={url} alt="" onError={(e) => { (e.target as HTMLElement).style.display = "none"; }} />
                          <button type="button" onClick={() => removeProductImage(url)}>×</button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="admin-form-actions">
                  <button className="button button-primary" disabled={loading}>{loading ? "Salvando..." : "Salvar produto"}</button>
                  <button type="button" className="button button-outline" onClick={() => setFormOpen(false)}>Cancelar</button>
                </div>
              </form>
              </div>
            ) : null}

            <div className="admin-table-wrapper">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th className="admin-table-selection">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todos os produtos"
                        checked={products.length > 0 && products.every((product) => selectedProductIds.includes(product.id))}
                        onChange={(event) => setSelectedProductIds(event.target.checked ? products.map((product) => product.id) : [])}
                      />
                    </th>
                    <th>Produto</th>
                    <th>Categoria</th>
                    <th>Preço</th>
                    <th>Estoque</th>
                    <th>Status</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((product) => {
                    const catName = categories.find((c) => c.id === product.categoryId)?.name ?? product.category?.name ?? "—";
                    return (
                      <tr key={product.id} className={product.active ? "" : "row-inactive"}>
                        <td className="admin-table-selection">
                          <input
                            type="checkbox"
                            aria-label={`Selecionar produto ${product.name}`}
                            checked={selectedProductIds.includes(product.id)}
                            onChange={(event) => setSelectedProductIds((current) => (
                              event.target.checked
                                ? [...current, product.id]
                                : current.filter((id) => id !== product.id)
                            ))}
                          />
                        </td>
                        <td><strong>{product.icon} {product.name}</strong><small>{product.slug}</small></td>
                        <td>{catName}</td>
                        <td>{money(product.priceInCents)}</td>
                        <td>{product.stock} un.</td>
                        <td>{product.active ? "Ativo" : "Inativo"}</td>
                        <td>
                          <div className="admin-row-actions">
                            <button className="button button-outline" onClick={() => startEdit(product)}>Editar</button>
                            <button className="button button-quiet" disabled={loading} onClick={() => toggleProduct(product)}>{product.active ? "Desativar" : "Ativar"}</button>
                            <button className="button button-quiet" disabled={loading} onClick={() => void deleteProduct(product)}>Excluir</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {section === "orders" ? (
          <section className="admin-section">
            {selectedOrder ? (
              <div className="admin-form">
                <div className="admin-form-header">
                  <h2>Detalhes do Pedido #{selectedOrder.id.slice(-8).toUpperCase()}</h2>
                  <button type="button" className="button button-quiet" onClick={() => setSelectedOrder(null)}>Voltar à lista</button>
                </div>
                <div className="admin-order-details-grid">
                  <p><strong>Cliente:</strong> {selectedOrder.customerName} ({selectedOrder.customerEmail}, {selectedOrder.customerPhone})</p>
                  <p><strong>Endereço:</strong> {selectedOrder.address}, {selectedOrder.addressNumber} - {selectedOrder.neighborhood}, {selectedOrder.city} / {selectedOrder.state} (CEP: {selectedOrder.postalCode})</p>
                  {selectedOrder.deliveryReference ? <p><strong>Referência:</strong> {selectedOrder.deliveryReference}</p> : null}
                  <p><strong>Método de Envio:</strong> {rotuloMetodoEnvio(selectedOrder.shippingMethod)} ({selectedOrder.shippingMethod}) {selectedOrder.shippingPending ? "(Frete pendente)" : ""}</p>
                  <p><strong>Pagamento:</strong> {selectedOrder.paymentMethod} {selectedOrder.cashChangeForInCents ? `(Troco para R$ ${(selectedOrder.cashChangeForInCents / 100).toFixed(2)})` : ""}</p>
                  <p><strong>Categoria:</strong> {selectedOrder.isTest ? "Teste" : "Pedido"}</p>
                  <p><strong>Status Atual:</strong> {statusLabel(selectedOrder.status)}</p>
                  
                  <h3>Itens do Pedido</h3>
                  <ul className="admin-order-items-list">
                    {selectedOrder.items.map((item, idx) => (
                      <li key={idx}>
                        <span>{item.quantity}x {item.productName}</span>
                        <span>{money(item.quantity * item.unitPriceInCents)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="admin-order-totals">
                    <p>Subtotal: {money(selectedOrder.subtotalInCents)}</p>
                    <p>Frete: {money(selectedOrder.shippingInCents)}</p>
                    {selectedOrder.discountInCents ? <p>Desconto: -{money(selectedOrder.discountInCents)}</p> : null}
                    <p><strong>Total: {money(selectedOrder.totalInCents)}</strong></p>
                  </div>
                </div>
                <div className="admin-form-actions">
                  <label>Alterar Status:
                    <select value={selectedOrder.status} onChange={(e) => void updateOrderStatus(selectedOrder, e.target.value)}>
                      {orderStatuses.map(([val, lbl]) => <option value={val} key={val}>{lbl}</option>)}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => void updateOrderTestCategory(selectedOrder, !selectedOrder.isTest)}
                  >
                    {selectedOrder.isTest ? "Manter como pedido normal" : "Marcar como teste"}
                  </button>
                  {selectedOrder.isTest ? (
                    <button type="button" className="button button-quiet" onClick={() => void deleteTestOrder(selectedOrder)}>
                      Excluir pedido de teste
                    </button>
                  ) : null}
                  <button type="button" className="button button-outline" onClick={() => setSelectedOrder(null)}>Fechar</button>
                </div>
              </div>
            ) : (
              <>
                <div className="admin-toolbar">
                  <label className="admin-order-status">Categoria
                    <select value={orderCategoryFilter} onChange={(event) => setOrderCategoryFilter(event.target.value as typeof orderCategoryFilter)}>
                      <option value="all">Todos os pedidos</option>
                      <option value="regular">Pedidos normais</option>
                      <option value="test">Teste</option>
                    </select>
                  </label>
                </div>
                <div className="admin-orders-list">
                  {orders.length === 0
                    ? <p className="admin-muted">Nenhum pedido recebido ainda.</p>
                    : visibleOrders.length === 0
                      ? <p className="admin-muted">Nenhum pedido nesta categoria.</p>
                      : visibleOrders.map(orderCard)}
                </div>
              </>
            )}
          </section>
        ) : null}

        {section === "customers" ? (
          <section className="admin-section">
            <div className="admin-toolbar">
              <input
                placeholder="Buscar por nome, e-mail ou telefone..."
                value={customerQuery}
                onChange={(e) => setCustomerQuery(e.target.value)}
              />
              <button className="button button-outline" onClick={exportCustomers} disabled={exportingCustomers}>
                {exportingCustomers ? "Exportando CSV..." : "Exportar Clientes (CSV)"}
              </button>
            </div>
            <div className="admin-table-wrapper">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Nome</th>
                    <th>E-mail</th>
                    <th>Telefone</th>
                    <th>Cadastrado em</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.name}</strong></td>
                      <td>{c.email}</td>
                      <td>{c.phone}</td>
                      <td>{new Date(c.createdAt).toLocaleDateString("pt-BR")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {customerCursor ? (
              <div className="admin-load-more">
                <button className="button button-outline" onClick={() => void loadCustomers(customerQuery, customerCursor, true)} disabled={loadingCustomers}>
                  {loadingCustomers ? "Carregando..." : "Carregar mais"}
                </button>
              </div>
            ) : null}
          </section>
        ) : null}

        {section === "inventory" ? (
          <section className="admin-section admin-shopping-list-section">
            <div className="admin-section-heading">
              <div className="admin-shopping-list-heading"><h2>Lista de compras</h2><p>Produtos ativos com estoque no mínimo configurado ou abaixo.</p></div>
              <div className="admin-shopping-list-actions">
                <button className="button button-outline" onClick={() => window.print()}>Exportar PDF</button>
                <small>Na janela de impressão, escolha “Salvar como PDF”.</small>
              </div>
            </div>
            <div className="admin-table-wrapper">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>Estoque Atual</th>
                    <th>Estoque Mínimo</th>
                    <th>Status</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {productsForSection.map((product) => (
                    <tr key={product.id}>
                      <td><strong>{product.icon} {product.name}</strong></td>
                      <td><span className="admin-badge-alert">{product.stock} un.</span></td>
                      <td>{product.minStock} un.</td>
                      <td>Estoque Baixo</td>
                      <td>
                        <button className="button button-outline" onClick={() => { setSection("products"); startEdit(product); }}>Editar Estoque</button>
                      </td>
                    </tr>
                  ))}
                  {productsForSection.length === 0 ? (
                    <tr><td colSpan={5} className="admin-muted">Nenhum produto com estoque crítico no momento.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {section === "delivery" ? (
          <section className="admin-section">
            <div className="admin-toolbar">
              <button className="button button-primary" onClick={() => startZoneEdit()}>+ Novo bairro / entrega</button>
            </div>

            <div className="admin-panel">
              <div className="admin-panel-heading">
                <div>
                  <h2>Entrega local por bairro</h2>
                  <p>
                    {bairrosAtivos.length} {bairrosAtivos.length === 1 ? "bairro ativo cadastrado" : "bairros ativos cadastrados"}.
                    O cliente digita o CEP e o sistema identifica o bairro. Cada bairro cadastrado tem a
                    distância de ida a partir da loja, e o valor da entrega é o resultado dessa distância
                    × fórmula do cálculo do frete. A caixinha de cálculo automático controla só a distância
                    por rota para bairro sem cadastro. Bairro desativado não recebe entrega local.
                  </p>
                </div>
              </div>
            </div>

            <div className="admin-form">
              <div className="admin-form-header">
                <h2>Cálculo do frete</h2>
              </div>
              <p className="admin-muted">
                Fórmula a partir do endereço da loja: distância até o cliente
                {settings.deliveryRoundTrip ?? true ? " (ida e volta)" : " (só ida)"} ÷ consumo do veículo
                × preço do combustível, mais taxa fixa e margem, respeitando o valor mínimo.
                Preencha o consumo e o preço do combustível: bairro com distância cadastrada usa a
                fórmula sempre; ative o cálculo automático para valer também, por rota, em bairro sem cadastro.
              </p>
              <div className="admin-form-grid">
                <label className="admin-checkbox-label">
                  <input
                    type="checkbox"
                    checked={settings.deliveryFormulaEnabled ?? false}
                    onChange={(e) => setSettings((c) => ({ ...c, deliveryFormulaEnabled: e.target.checked }))}
                  />
                  Ativar cálculo automático
                </label>
                <label className="admin-checkbox-label">
                  <input
                    type="checkbox"
                    checked={settings.deliveryRoundTrip ?? true}
                    onChange={(e) => setSettings((c) => ({ ...c, deliveryRoundTrip: e.target.checked }))}
                  />
                  Cobrar ida e volta
                </label>
                <label>Endereço de origem
                  <input
                    value={settings.deliveryOriginAddress ?? ORIGEM_ENTREGA_PADRAO.address}
                    onChange={(e) => setSettings((c) => ({ ...c, deliveryOriginAddress: e.target.value }))}
                    placeholder={ORIGEM_ENTREGA_PADRAO.address}
                  />
                </label>
                <label>CEP de origem
                  <input
                    value={settings.deliveryOriginPostalCode ?? "60191-365"}
                    onChange={(e) => setSettings((c) => ({ ...c, deliveryOriginPostalCode: e.target.value }))}
                    placeholder="60191-365"
                    inputMode="numeric"
                  />
                </label>
                <label>Consumo do veículo (km/L)
                  <input
                    type="number" min="1" max="50" step="0.1" inputMode="decimal"
                    value={settings.vehicleConsumptionKmPerLiter ?? ""}
                    onChange={(e) => setSettings((c) => ({
                      ...c,
                      vehicleConsumptionKmPerLiter: e.target.value === "" ? null : Number(e.target.value),
                    }))}
                    placeholder="Ex: 12"
                  />
                </label>
                <label>Preço do combustível (R$/L)
                  <input
                    type="number" min="0.01" max="50" step="0.01" inputMode="decimal"
                    value={settings.fuelPriceInCents ? settings.fuelPriceInCents / 100 : ""}
                    onChange={(e) => setSettings((c) => ({
                      ...c,
                      fuelPriceInCents: e.target.value === "" ? null : Math.round(Number(e.target.value) * 100),
                    }))}
                    placeholder="Ex: 5,89"
                  />
                </label>
                <label>Taxa fixa (R$)
                  <input
                    type="number" min="0" step="0.50" inputMode="decimal"
                    value={(settings.deliveryFixedFeeInCents ?? 0) / 100}
                    onChange={(e) => setSettings((c) => ({
                      ...c,
                      deliveryFixedFeeInCents: Math.round((Number(e.target.value) || 0) * 100),
                    }))}
                  />
                </label>
                <label>Margem (%)
                  <input
                    type="number" min="0" max="500" step="1" inputMode="decimal"
                    value={settings.deliveryMarginPercent ?? 0}
                    onChange={(e) => setSettings((c) => ({
                      ...c,
                      deliveryMarginPercent: Number(e.target.value) || 0,
                    }))}
                  />
                </label>
                <label>Valor mínimo (R$)
                  <input
                    type="number" min="0" step="0.50" inputMode="decimal"
                    value={(settings.deliveryMinimumFeeInCents ?? 0) / 100}
                    onChange={(e) => setSettings((c) => ({
                      ...c,
                      deliveryMinimumFeeInCents: Math.round((Number(e.target.value) || 0) * 100),
                    }))}
                  />
                </label>
                <label>Arredondamento
                  <select
                    value={settings.deliveryRoundingInCents ?? 50}
                    onChange={(e) => setSettings((c) => ({
                      ...c,
                      deliveryRoundingInCents: Number(e.target.value),
                    }))}
                  >
                    <option value={10}>R$ 0,10</option>
                    <option value={50}>R$ 0,50</option>
                    <option value={100}>R$ 1,00</option>
                  </select>
                </label>
                <label>Exemplo: destino a quantos km?
                  <input
                    type="number" min="0" step="0.5" inputMode="decimal"
                    value={exemploDistanciaKm}
                    onChange={(e) => setExemploDistanciaKm(e.target.value)}
                  />
                </label>
              </div>
              <p className="admin-muted">
                {exemploFrete
                  ? `Exemplo ao vivo: ${exemploFrete.distanciaKm.toLocaleString("pt-BR")} km de ida = ` +
                    `${exemploFrete.kmConsiderados.toLocaleString("pt-BR")} km considerados, ` +
                    `${exemploFrete.litros.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} L, ` +
                    `combustível ${money(exemploFrete.custoCombustivelCentavos)} → frete de ${money(exemploFrete.totalCentavos)}.`
                  : "Preencha o consumo do veículo e o preço do combustível para ver o exemplo ao vivo da fórmula."}
              </p>
              <div className="admin-form-actions">
                <button type="button" className="button button-primary" disabled={loading} onClick={() => void saveDeliveryFormula()}>
                  {loading ? "Salvando..." : "Salvar cálculo do frete"}
                </button>
              </div>
            </div>

            {zoneFormOpen ? (
              <div
                className="admin-form-modal-backdrop"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) setZoneFormOpen(false);
                }}
              >
              <form
                className="admin-form admin-zone-dialog"
                onSubmit={saveZone}
                role="dialog"
                aria-modal="true"
                aria-labelledby="admin-zone-form-title"
              >
                <div className="admin-form-header">
                  <h2 id="admin-zone-form-title">{zoneForm.id ? "Editar bairro" : "Novo bairro"}</h2>
                  <button type="button" className="button button-quiet" onClick={() => setZoneFormOpen(false)}>Fechar</button>
                </div>
                <div className="admin-form-grid">
                  <label>Bairro
                    <input required value={zoneForm.name} onChange={(e) => setZoneForm((c) => ({ ...c, name: e.target.value }))} placeholder="Ex: Aldeota" />
                  </label>
                  <label>Distância da loja (km)
                    <input required inputMode="decimal" value={zoneForm.distance} onChange={(e) => setZoneForm((c) => ({ ...c, distance: e.target.value }))} placeholder="Ex: 5,5" />
                  </label>
                  <label className="admin-checkbox-label">
                    <input type="checkbox" checked={zoneForm.active} onChange={(e) => setZoneForm((c) => ({ ...c, active: e.target.checked }))} />
                    Bairro ativo
                  </label>
                </div>
                <p className="admin-muted">
                  {valorFormCalculado
                    ? `Valor calculado: ${money(valorFormCalculado.totalCentavos)} (distância × fórmula do cálculo do frete).`
                    : parametrosFormulaProntos
                      ? "Informe a distância para ver o valor calculado pela fórmula."
                      : "Preencha o consumo do veículo e o preço do combustível no cálculo do frete para o valor sair da distância × fórmula."}
                </p>
                <div className="admin-form-actions">
                  <button className="button button-primary" disabled={loading}>{loading ? "Salvando..." : "Salvar bairro"}</button>
                  <button type="button" className="button button-outline" onClick={() => setZoneFormOpen(false)}>Cancelar</button>
                </div>
              </form>
              </div>
            ) : null}

            <form className="admin-form" onSubmit={saveBulkNeighborhoods}>
              <div className="admin-form-header">
                <h2>Cadastrar vários bairros de uma vez</h2>
              </div>
              <div className="admin-form-grid">
                <label>Bairros, um por linha
                  <textarea
                    rows={6}
                    value={bulkNeighborhoods}
                    onChange={(e) => setBulkNeighborhoods(e.target.value)}
                    placeholder={"Aldeota\nCentro\nMeireles"}
                  />
                </label>
                <label>Distância padrão (km)
                  <input required inputMode="decimal" value={bulkDistance} onChange={(e) => setBulkDistance(e.target.value)} placeholder="Ex: 5,5" />
                </label>
              </div>
              <p className="admin-muted">
                Todos entram ativos com essa distância padrão, e o valor de cada um sai da distância ×
                fórmula; depois é só editar bairro a bairro para ajustar a distância real de cada um.
                Bairros já cadastrados são ignorados. A lista pronta vem dos bairros oficiais de Fortaleza
                do SIMDA/Prefeitura ({BAIRROS_FORTALEZA.length} bairros).
              </p>
              <div className="admin-form-actions">
                <button
                  type="button"
                  className="button button-outline"
                  disabled={loading}
                  onClick={() => setBulkNeighborhoods(BAIRROS_FORTALEZA.join("\n"))}
                >
                  Preencher com os bairros de Fortaleza
                </button>
                <button className="button button-primary" disabled={loading}>{loading ? "Cadastrando..." : "Adicionar todos"}</button>
              </div>
            </form>

            <div className="admin-table-wrapper">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Bairro</th>
                    <th>Distância</th>
                    <th>Valor calculado</th>
                    <th>Ativo</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveryZones.map((zone) => (
                    <tr key={zone.id}>
                      <td>
                        <strong>{zone.name}</strong>
                        {!zone.neighborhood && zone.postalCodeStart ? (
                          <small className="admin-muted"> · cadastro antigo por faixa de CEP</small>
                        ) : null}
                      </td>
                      <td>{zone.distanceKm !== null && zone.distanceKm !== undefined
                        ? `${zone.distanceKm.toLocaleString("pt-BR")} km`
                        : "—"}</td>
                      <td>{(() => {
                        const calculado = valorCalculado(zone.distanceKm);
                        return calculado
                          ? money(calculado.totalCentavos)
                          : `${money(zone.priceInCents)} (reserva)`;
                      })()}</td>
                      <td>{zone.active ? "Ativo" : "Inativo"}</td>
                      <td>
                        <div className="admin-row-actions">
                          <button className="button button-outline" onClick={() => startZoneEdit(zone)}>Editar</button>
                          <button className="button button-quiet" onClick={() => void toggleZone(zone)}>{zone.active ? "Desativar" : "Ativar"}</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {deliveryZones.length === 0 ? (
                    <tr><td colSpan={5} className="admin-muted">Nenhum bairro cadastrado. Cadastre o primeiro bairro ou vários de uma vez acima.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {section === "revenue" ? (
          <section className="admin-section">
            <div className="admin-toolbar">
              <div className="admin-period-buttons">
                {[
                  ["7", "Últimos 7 dias"],
                  ["30", "Últimos 30 dias"],
                  ["90", "Últimos 90 dias"],
                  ["all", "Todo o período"],
                ].map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    className={`button ${salesQuery === `days=${val}` ? "button-primary" : "button-outline"}`}
                    onClick={() => setSalesQuery(`days=${val}`)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="admin-metric-grid">
              <article className="admin-metric-card"><span>Receita Total</span><strong>{money(sales?.revenueInCents ?? 0)}</strong><small>{sales?.periodLabel}</small></article>
              <article className="admin-metric-card"><span>Lucro Bruto</span><strong>{sales?.grossProfitInCents === null || sales?.grossProfitInCents === undefined ? "Indisponível" : money(sales.grossProfitInCents)}</strong><small>Margem: {sales?.grossMarginPercent ?? 0}%</small></article>
              <article className="admin-metric-card"><span>Total de Pedidos</span><strong>{sales?.orderCount ?? 0}</strong><small>No período selecionado</small></article>
            </div>

            <div className="admin-panel">
              <div className="admin-panel-heading"><h2>Desempenho de Produtos Vendidos</h2></div>
              <div className="admin-table-wrapper">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Produto</th>
                      <th>Qtd Vendida</th>
                      <th>Receita Gerada</th>
                      <th>Lucro Bruto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(sales?.productsSold ?? []).map((p) => (
                      <tr key={p.productId ?? p.name}>
                        <td><strong>{p.name}</strong></td>
                        <td>{p.quantitySold} un.</td>
                        <td>{money(p.revenueInCents)}</td>
                        <td>{p.grossProfitInCents !== null ? money(p.grossProfitInCents) : "Custo não cadastrado"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        ) : null}

        {section === "health" ? (
          <section className="admin-section admin-health">
            <div className="admin-toolbar admin-health-toolbar">
              <p className="admin-muted">
                {health
                  ? `Última leitura: ${new Date(health.capturedAt).toLocaleString("pt-BR")} · resposta em ${health.latencyMs} ms`
                  : "Lendo o banco agora…"}
              </p>
              <button type="button" className="button button-primary" onClick={() => void loadHealth()} disabled={loadingHealth}>
                {loadingHealth ? "Atualizando…" : "Atualizar agora"}
              </button>
            </div>

            {healthError ? <div className="admin-alert admin-alert-error">{healthError}</div> : null}
            {!health && !healthError ? <p className="admin-muted">Carregando a saúde do banco…</p> : null}

            {health ? (
              <>
                <div className="admin-metric-grid admin-health-cards">
                  <article className="admin-metric-card">
                    <span>Banco de dados</span>
                    <strong>{health.database.status === "connected" ? "Conectado" : health.database.status}</strong>
                    <small>{health.database.name} · no ar desde {health.database.serverStartedAt ? new Date(health.database.serverStartedAt).toLocaleString("pt-BR") : "—"}</small>
                  </article>
                  <article className="admin-metric-card">
                    <span>Tamanho do banco</span>
                    <strong>{formatBytes(health.database.sizeBytes)}</strong>
                    <small>{formatPercent(percentOf(health.database.sizeBytes, FREE_DATABASE_LIMIT_BYTES))} do limite de 500 MB do plano Free</small>
                    <div className="admin-health-bar" role="img" aria-label={`Banco usando ${formatPercent(percentOf(health.database.sizeBytes, FREE_DATABASE_LIMIT_BYTES))} de 500 MB`}>
                      <i style={{ width: `${Math.max(1, percentOf(health.database.sizeBytes, FREE_DATABASE_LIMIT_BYTES) ?? 0)}%` }} />
                    </div>
                  </article>
                  <article className="admin-metric-card">
                    <span>Conexões</span>
                    <strong>{health.database.connections.total ?? "—"} / {health.database.maxConnections}</strong>
                    <small>{health.database.connections.active ?? "—"} ativa(s) · {health.database.connections.idle ?? "—"} ociosa(s)</small>
                    <div className="admin-health-bar" role="img" aria-label={`Conexões usando ${formatPercent(percentOf(health.database.connections.total, health.database.maxConnections))} do máximo`}>
                      <i style={{ width: `${Math.max(1, percentOf(health.database.connections.total, health.database.maxConnections) ?? 0)}%` }} />
                    </div>
                  </article>
                  <article className="admin-metric-card">
                    <span>Cache de leitura</span>
                    <strong>{formatPercent(health.database.cacheHitPercent)}</strong>
                    <small>Transações confirmadas: {(health.database.transactionsCommitted ?? 0).toLocaleString("pt-BR")} · revertidas: {(health.database.transactionsRolledBack ?? 0).toLocaleString("pt-BR")}</small>
                  </article>
                </div>

                <div className="admin-dashboard-grid admin-health-grid">
                  <section className="admin-panel">
                    <div className="admin-panel-heading"><div><h2>Tabelas maiores</h2><p>Tamanho total com índices, leitura direta do Postgres.</p></div></div>
                    <div className="admin-health-tables">
                      {health.tables.map((table, index) => {
                        const max = Math.max(1, ...(health.tables.map((entry) => entry.totalBytes ?? 0)));
                        return (
                          <div className="admin-health-table-row" key={table.name} style={{ animationDelay: `${index * 55}ms` }}>
                            <div>
                              <strong>{table.name}</strong>
                              <small>{(table.estimatedRows ?? 0).toLocaleString("pt-BR")} registro(s) estimado(s) · índices {formatBytes(table.indexBytes)}</small>
                            </div>
                            <span>{formatBytes(table.totalBytes)}</span>
                            <div className="admin-health-bar"><i style={{ width: `${Math.max(2, ((table.totalBytes ?? 0) / max) * 100)}%` }} /></div>
                          </div>
                        );
                      })}
                      {health.tables.length === 0 ? <p className="admin-muted">Nenhuma tabela pública encontrada nesta leitura.</p> : null}
                    </div>
                  </section>

                  <section className="admin-panel">
                    <div className="admin-panel-heading"><div><h2>Registros da loja</h2><p>Contagem real no momento da leitura.</p></div></div>
                    <ul className="admin-health-records">
                      <li><span>Categorias</span><strong>{health.records.categories.toLocaleString("pt-BR")}</strong></li>
                      <li><span>Produtos</span><strong>{health.records.products.toLocaleString("pt-BR")}</strong></li>
                      <li><span>Pedidos</span><strong>{health.records.orders.toLocaleString("pt-BR")}</strong></li>
                      <li><span>Clientes</span><strong>{health.records.customers.toLocaleString("pt-BR")}</strong></li>
                      <li><span>Bairros de entrega</span><strong>{health.records.deliveryZones.toLocaleString("pt-BR")}</strong></li>
                    </ul>
                  </section>
                </div>

                <section className="admin-panel admin-health-usage">
                  <div className="admin-panel-heading"><div><h2>Uso oficial do Supabase</h2><p>Egress, armazenamento e usuários do ciclo, pela API oficial da organização.</p></div></div>
                  {health.supabaseUsage.status === "not_configured" ? (
                    <div className="admin-alert">
                      Ainda não configurado neste servidor: falta {health.supabaseUsage.missing.join(" e ")} nas variáveis de ambiente da Vercel.
                      Os números acima já são reais, lidos direto do banco; o uso oficial do ciclo só aparece depois dessa configuração, sem estimativa no lugar.
                    </div>
                  ) : null}
                  {health.supabaseUsage.status === "error" ? (
                    <div className="admin-alert admin-alert-error">
                      A API de uso do Supabase não respondeu{health.supabaseUsage.httpStatus ? ` (HTTP ${health.supabaseUsage.httpStatus})` : ""}: {health.supabaseUsage.message}
                      {" "}Os números do banco acima seguem válidos; nenhum valor de uso foi inventado.
                    </div>
                  ) : null}
                  {health.supabaseUsage.status === "ok" ? (
                    <ul className="admin-health-records">
                      {health.supabaseUsage.meters.map((meter) => (
                        <li key={meter.name}><span>{meter.name}</span><strong>{meter.value.toLocaleString("pt-BR")}{meter.unit ? ` ${meter.unit}` : ""}</strong></li>
                      ))}
                    </ul>
                  ) : null}
                </section>
              </>
            ) : null}
          </section>
        ) : null}

        {section === "plataforma" ? (
          <PlataformaAdmin orders={orders} products={products} customers={customers} updateOrderStatus={async (order, status) => { const full = orders.find((item) => item.id === order.id); if (full) await updateOrderStatus(full, status); }} />
        ) : null}

        {section === "company" ? (
          <section className="admin-section">
            <form className="admin-form admin-company-form" onSubmit={saveCompany}>
              <h2>Configurações da Loja e Dados da Empresa</h2>
              <div className="admin-form-grid">
                <label>Nome Fantasia
                  <input required value={settings.name} onChange={(e) => setSettings((c) => ({ ...c, name: e.target.value }))} />
                </label>
                <label>Razão Social
                  <input value={settings.legalName} onChange={(e) => setSettings((c) => ({ ...c, legalName: e.target.value }))} />
                </label>
                <label>CNPJ / CPF
                  <input value={settings.document} onChange={(e) => setSettings((c) => ({ ...c, document: e.target.value }))} />
                </label>
                <label>E-mail de Contato
                  <input type="email" value={settings.email} onChange={(e) => setSettings((c) => ({ ...c, email: e.target.value }))} />
                </label>
                <label>Telefone
                  <input value={settings.phone} onChange={(e) => setSettings((c) => ({ ...c, phone: e.target.value }))} />
                </label>
                <label>WhatsApp
                  <input value={settings.whatsapp} onChange={(e) => setSettings((c) => ({ ...c, whatsapp: e.target.value }))} />
                </label>
                <label>CEP
                  <input value={settings.postalCode} onChange={(e) => setSettings((c) => ({ ...c, postalCode: e.target.value }))} />
                </label>
                <label>Endereço
                  <input value={settings.address} onChange={(e) => setSettings((c) => ({ ...c, address: e.target.value }))} />
                </label>
                <label>Cidade
                  <input value={settings.city} onChange={(e) => setSettings((c) => ({ ...c, city: e.target.value }))} />
                </label>
                <label>Estado (UF)
                  <input maxLength={2} value={settings.state} onChange={(e) => setSettings((c) => ({ ...c, state: e.target.value }))} />
                </label>
                <label>Instagram
                  <input value={settings.instagram} onChange={(e) => setSettings((c) => ({ ...c, instagram: e.target.value }))} placeholder="@rachidheadshop" />
                </label>
              </div>
              <div className="admin-form-actions">
                <button className="button button-primary" disabled={loading}>{loading ? "Salvando..." : "Salvar dados da empresa"}</button>
              </div>
            </form>
          </section>
        ) : null}
        </section>
      </div>
    </main>
  );
}