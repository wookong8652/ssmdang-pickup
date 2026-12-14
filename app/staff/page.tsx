
"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Bread = {
  id: number;
  name: string;
  price: number;
  emoji: string;
  stock: number;
};

type ReceiptItem = {
  id: number;
  name: string;
  emoji: string;
  price: number;
  quantity: number;
};

type Receipt = {
  queueNumber: number;
  customerName: string;
  items: ReceiptItem[];
  totalQuantity: number;
  totalPrice: number;
  ahead: number | null;
  createdAt: string;
};

export default function StaffPage() {
  const [breads, setBreads] = useState<Bread[]>([]);
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  const today = () =>
    new Date().toLocaleDateString("sv-SE", {
      timeZone: "Asia/Seoul",
    });

  const loadData = async () => {
    setLoading(true);

    const { data: breadData, error } = await supabase
      .from("breads")
      .select("id, name, price, emoji")
      .order("id");

    if (error) {
      setMessage("빵 정보를 불러오지 못했습니다: " + error.message);
      setLoading(false);
      return;
    }

    const { data: batches, error: batchError } = await supabase
      .from("production_batches")
      .select("bread_id, remaining_quantity")
      .eq("production_date", today())
      .eq("is_active", true);

    if (batchError) {
      setMessage("재고 정보를 불러오지 못했습니다: " + batchError.message);
      setLoading(false);
      return;
    }

    const updatedBreads: Bread[] = (breadData || []).map((bread) => ({
      id: bread.id,
      name: bread.name,
      price: Number(bread.price) || 0,
      emoji: bread.emoji || "🥐",
      stock:
        batches?.find((batch) => batch.bread_id === bread.id)
          ?.remaining_quantity ?? 0,
    }));

    setBreads(updatedBreads);

    setQuantities((prev) => {
      const next: Record<number, number> = {};

      updatedBreads.forEach((bread) => {
        next[bread.id] = Math.min(prev[bread.id] || 0, bread.stock);
      });

      return next;
    });

    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const changeQuantity = (id: number, amount: number) => {
    const bread = breads.find((item) => item.id === id);
    if (!bread) return;

    setQuantities((prev) => ({
      ...prev,
      [id]: Math.max(
        0,
        Math.min(bread.stock, (prev[id] || 0) + amount)
      ),
    }));
  };

  const selected = breads.filter(
    (bread) => (quantities[bread.id] || 0) > 0
  );

  const totalQuantity = selected.reduce(
    (sum, bread) => sum + quantities[bread.id],
    0
  );

  const total = selected.reduce(
    (sum, bread) => sum + bread.price * quantities[bread.id],
    0
  );

  const submitOrder = async () => {
    const customerName = name.trim();

    if (!customerName) {
      setMessage("고객 이름을 입력해 주세요.");
      return;
    }

    if (selected.length === 0) {
      setMessage("빵을 하나 이상 선택해 주세요.");
      return;
    }

    setSubmitting(true);
    setMessage("");
    setReceipt(null);

    const receiptItems: ReceiptItem[] = selected.map((bread) => ({
      id: bread.id,
      name: bread.name,
      emoji: bread.emoji,
      price: bread.price,
      quantity: quantities[bread.id],
    }));

    const { data, error } = await supabase.rpc("create_waiting_order", {
      p_channel: "onsite",
      p_customer_name: customerName,
      p_items: selected.map((bread) => ({
        bread_id: bread.id,
        quantity: quantities[bread.id],
      })),
    });

    if (error) {
      setMessage("현장 접수 실패: " + error.message);
      await loadData();
      setSubmitting(false);
      return;
    }

    const queueNumber = Number(data?.queue_number);

    if (!queueNumber) {
      setMessage("접수는 처리되었지만 대기 번호를 확인할 수 없습니다.");
      await loadData();
      setSubmitting(false);
      return;
    }

    let ahead: number | null = null;

    const { count, error: countError } = await supabase
      .from("waiting_orders")
      .select("id", { count: "exact", head: true })
      .lt("queue_number", queueNumber)
      .in("status", ["waiting", "called"])
      .eq("order_date", today());

    if (!countError) {
      ahead = count || 0;
    }

    setReceipt({
      queueNumber,
      customerName,
      items: receiptItems,
      totalQuantity,
      totalPrice: total,
      ahead,
      createdAt: new Date().toLocaleTimeString("ko-KR", {
        timeZone: "Asia/Seoul",
        hour: "2-digit",
        minute: "2-digit",
      }),
    });

    setName("");
    setQuantities({});
    setMessage("현장 접수가 정상적으로 완료되었습니다.");

    await loadData();
    setSubmitting(false);
  };

  const resetReceipt = () => {
    setReceipt(null);
    setMessage("");
  };

  return (
    <main className="min-h-screen bg-slate-100 text-slate-800">
      <header className="bg-blue-950 px-6 py-6 text-white">
        <div className="mx-auto max-w-3xl">
          <p className="text-sm tracking-widest text-blue-200">
            SUNGSIMDANG STAFF
          </p>
          <div className="mt-2 flex items-center justify-between gap-3">
            <h1 className="text-2xl font-black">직원 현장 접수</h1>
            <span className="rounded-full bg-blue-800 px-3 py-1 text-xs font-bold">
              현장 전용
            </span>
          </div>
          <p className="mt-2 text-sm text-blue-200">
            매장 방문 고객의 빵 예약과 대기 번호를 등록합니다.
          </p>
        </div>
      </header>

      <section className="mx-auto max-w-3xl space-y-6 p-5">
        {receipt && (
          <section className="overflow-hidden rounded-2xl border border-green-200 bg-white shadow-sm">
            <div className="bg-green-700 p-6 text-center text-white">
              <p className="text-sm font-bold text-green-100">
                ONSITE RESERVATION COMPLETE
              </p>
              <h2 className="mt-2 text-2xl font-black">
                현장 접수가 완료되었습니다!
              </h2>
              <p className="mt-2 text-sm text-green-100">
                {receipt.customerName} 고객님
              </p>
              <p className="mt-5 text-6xl font-black">
                {receipt.queueNumber}번
              </p>
              <p className="mt-2 text-sm text-green-100">
                대기 번호를 고객에게 안내해 주세요.
              </p>
            </div>

            <div className="p-6">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-100 p-4">
                  <p className="text-xs text-slate-500">내 앞 대기 인원</p>
                  <p className="mt-2 text-2xl font-black">
                    {receipt.ahead === null ? "확인 불가" : `${receipt.ahead}명`}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-100 p-4">
                  <p className="text-xs text-slate-500">접수 시각</p>
                  <p className="mt-2 text-2xl font-black">
                    {receipt.createdAt}
                  </p>
                </div>
              </div>

              <h3 className="mt-6 font-black">예약 상품 확인</h3>

              <div className="mt-3 divide-y">
                {receipt.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between py-3"
                  >
                    <div>
                      <p className="font-bold">
                        {item.emoji} {item.name}
                      </p>
                      <p className="mt-1 text-sm text-slate-500">
                        {item.price.toLocaleString()}원 × {item.quantity}개
                      </p>
                    </div>
                    <strong>
                      {(item.price * item.quantity).toLocaleString()}원
                    </strong>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex justify-between border-t pt-4">
                <span className="text-slate-500">
                  총 {receipt.totalQuantity}개
                </span>
                <strong className="text-xl">
                  {receipt.totalPrice.toLocaleString()}원
                </strong>
              </div>

              <div className="mt-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                <p className="font-bold">고객 안내</p>
                <p className="mt-1">
                  대기 번호가 호출되면 이 번호를 직원에게 보여주고
                  예약한 빵을 수령하시면 됩니다.
                </p>
              </div>

              <button
                onClick={resetReceipt}
                className="mt-6 w-full rounded-xl bg-blue-950 py-4 font-bold text-white"
              >
                다음 고객 접수하기
              </button>
            </div>
          </section>
        )}

        {message && !receipt && (
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
            {message}
          </div>
        )}

        {!receipt && (
          <>
            <section className="rounded-2xl bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-black">고객 정보</h2>
                <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-bold text-blue-800">
                  직원 등록
                </span>
              </div>
              <label className="mt-4 block text-sm font-bold">
                고객 이름
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="고객 이름을 입력해 주세요."
                maxLength={30}
                className="mt-2 w-full rounded-xl border border-slate-200 p-3 outline-none focus:border-blue-700"
              />
            </section>

            <section className="rounded-2xl bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-black">빵 선택</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    남은 재고 범위 내에서 수량을 선택하세요.
                  </p>
                </div>
                <button
                  onClick={loadData}
                  disabled={loading}
                  className="shrink-0 text-sm font-bold text-blue-700 disabled:opacity-40"
                >
                  재고 새로고침
                </button>
              </div>

              {loading ? (
                <p className="py-8 text-center text-slate-500">
                  재고를 불러오는 중...
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {breads.map((bread) => {
                    const quantity = quantities[bread.id] || 0;
                    const soldOut = bread.stock <= 0;

                    return (
                      <div
                        key={bread.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-4"
                      >
                        <div className="min-w-0">
                          <p className="font-bold">
                            {bread.emoji} {bread.name}
                          </p>
                          <p className="mt-1 text-sm text-slate-500">
                            {bread.price.toLocaleString()}원
                          </p>
                          <p
                            className={`mt-1 text-xs font-bold ${
                              soldOut ? "text-red-600" : "text-green-700"
                            }`}
                          >
                            {soldOut ? "품절" : `남은 수량 ${bread.stock}개`}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-3">
                          <button
                            onClick={() => changeQuantity(bread.id, -1)}
                            disabled={quantity <= 0 || soldOut}
                            className="h-9 w-9 rounded-lg border disabled:opacity-30"
                          >
                            -
                          </button>
                          <strong className="w-5 text-center">
                            {quantity}
                          </strong>
                          <button
                            onClick={() => changeQuantity(bread.id, 1)}
                            disabled={soldOut || quantity >= bread.stock}
                            className="h-9 w-9 rounded-lg border disabled:opacity-30"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {breads.length === 0 && (
                    <p className="py-8 text-center text-slate-500">
                      등록된 빵이 없습니다.
                    </p>
                  )}
                </div>
              )}
            </section>

            <section className="rounded-2xl bg-white p-6 shadow-sm">
              <h2 className="text-xl font-black">접수 내역</h2>

              <div className="mt-4 flex justify-between">
                <span className="text-slate-500">선택 수량</span>
                <strong>{totalQuantity}개</strong>
              </div>

              <div className="mt-3 flex justify-between">
                <span className="text-slate-500">상품 금액</span>
                <strong className="text-xl">
                  {total.toLocaleString()}원
                </strong>
              </div>

              <button
                onClick={submitOrder}
                disabled={
                  loading ||
                  submitting ||
                  selected.length === 0 ||
                  !name.trim()
                }
                className="mt-6 w-full rounded-xl bg-blue-950 py-4 font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                {submitting ? "접수 처리 중..." : "현장 접수 완료"}
              </button>

              <p className="mt-3 text-center text-xs text-slate-400">
                결제는 구현하지 않으며 매장 수령 시 진행합니다.
              </p>
            </section>
          </>
        )}

        <div className="grid grid-cols-2 gap-3">
          <a
            href="/"
            className="rounded-xl border border-slate-300 bg-white p-4 text-center text-sm font-bold"
          >
            손님 화면
          </a>
          <a
            href="/admin"
            className="rounded-xl border border-slate-300 bg-white p-4 text-center text-sm font-bold"
          >
            운영자 화면
          </a>
        </div>
      </section>
    </main>
  );
}
