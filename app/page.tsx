
"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Bread = {
  id: number;
  name: string;
  description: string;
  price: number;
  emoji: string;
  stock: number;
};

type OrderResult = {
  success: boolean;
  order_id: number;
  queue_number: number;
  total: number;
  status: string;
};

type ReservedBread = {
  bread_id: number;
  quantity: number;
  unit_price: number;
  name: string;
  emoji: string;
};

type QueueInfo = {
  orderId: number;
  queueNumber: number;
  customerName: string;
  status: string;
  ahead: number;
  total: number;
  items: ReservedBread[];
};

type PaymentStep = "order" | "payment";

const getToday = () =>
  new Date().toLocaleDateString("sv-SE", {
    timeZone: "Asia/Seoul",
  });

const statusLabel = (status: string) => {
  if (status === "waiting") return "대기 중";
  if (status === "called") return "픽업 호출";
  if (status === "completed") return "수령 완료";
  return status;
};

export default function Home() {
  const [breads, setBreads] = useState<Bread[]>([]);
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [customerName, setCustomerName] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [searching, setSearching] = useState(false);

  const [message, setMessage] = useState("");
  const [myOrder, setMyOrder] = useState<QueueInfo | null>(null);

  const [searchName, setSearchName] = useState("");
  const [searchResults, setSearchResults] = useState<QueueInfo[]>([]);

  const [paymentStep, setPaymentStep] = useState<PaymentStep>("order");
  const [paymentMethod, setPaymentMethod] = useState("card");

  const loadBreads = async () => {
    setLoading(true);

    const today = getToday();

    const { data: breadData, error: breadError } = await supabase
      .from("breads")
      .select("id, name, description, price, emoji")
      .order("id");

    if (breadError) {
      setMessage("빵 정보를 불러오지 못했습니다: " + breadError.message);
      setLoading(false);
      return;
    }

    const { data: batchData, error: batchError } = await supabase
      .from("production_batches")
      .select("bread_id, remaining_quantity")
      .eq("is_active", true)
      .eq("production_date", today);

    if (batchError) {
      setMessage("재고 정보를 불러오지 못했습니다: " + batchError.message);
      setLoading(false);
      return;
    }

    const result: Bread[] = (breadData || []).map((bread) => {
      const batch = (batchData || []).find(
        (item) => item.bread_id === bread.id
      );

      return {
        id: bread.id,
        name: bread.name,
        description: bread.description || "",
        price: Number(bread.price) || 0,
        emoji: bread.emoji || "🥐",
        stock: batch ? Number(batch.remaining_quantity) || 0 : 0,
      };
    });

    setBreads(result);

    setQuantities((prev) => {
      const next: Record<number, number> = {};

      result.forEach((bread) => {
        next[bread.id] = Math.min(prev[bread.id] || 0, bread.stock);
      });

      return next;
    });

    setLoading(false);
  };

  useEffect(() => {
    loadBreads();
  }, []);

  const changeQuantity = (breadId: number, amount: number) => {
    const bread = breads.find((item) => item.id === breadId);
    if (!bread) return;

    setQuantities((prev) => {
      const current = prev[breadId] || 0;
      const currentTotal = Object.values(prev).reduce(
        (sum, quantity) => sum + quantity,
        0
      );

      // 온라인 예약은 빵 종류와 관계없이 총 5개까지만 선택 가능
      if (amount > 0 && currentTotal >= 5) {
        setMessage("온라인 예약은 1회 주문당 총 5개까지만 구매할 수 있습니다.");
        return prev;
      }

      const next = Math.max(0, Math.min(bread.stock, current + amount));
      setMessage("");
      return { ...prev, [breadId]: next };
    });
  };

  const selectedItems = breads.filter(
    (bread) => (quantities[bread.id] || 0) > 0
  );

  const totalQuantity = selectedItems.reduce(
    (sum, bread) => sum + quantities[bread.id],
    0
  );

  const totalPrice = selectedItems.reduce(
    (sum, bread) => sum + bread.price * quantities[bread.id],
    0
  );

  const getAheadCount = async (queueNumber: number, orderDate: string) => {
    const { count, error } = await supabase
      .from("waiting_orders")
      .select("id", { count: "exact", head: true })
      .lt("queue_number", queueNumber)
      .in("status", ["waiting", "called"])
      .eq("order_date", orderDate);

    if (error) {
      throw new Error("앞 대기 인원을 확인하지 못했습니다: " + error.message);
    }

    return count || 0;
  };

  // 1단계: 주문 내용을 확인하고 결제 화면으로 이동
  const goToPayment = () => {
    const trimmedName = customerName.trim();

    if (!trimmedName) {
      setMessage("고객 이름을 입력해 주세요.");
      return;
    }

    if (selectedItems.length === 0) {
      setMessage("예약할 빵을 하나 이상 선택해 주세요.");
      return;
    }

    if (totalQuantity > 5) {
      setMessage("온라인 예약은 1회 주문당 총 5개까지만 구매할 수 있습니다.");
      return;
    }

    if (selectedItems.some((bread) => quantities[bread.id] > bread.stock)) {
      setMessage("재고 수량이 변경되었습니다. 재고를 새로고침해 주세요.");
      return;
    }

    setMessage("");
    setPaymentStep("payment");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // 2단계: 모의 결제 완료 후 실제 예약 RPC 실행
  const completeMockPayment = async () => {
    const trimmedName = customerName.trim();

    if (!trimmedName || selectedItems.length === 0) {
      setMessage("예약 정보를 다시 확인해 주세요.");
      setPaymentStep("order");
      return;
    }

    if (totalQuantity > 5) {
      setMessage("온라인 예약은 1회 주문당 총 5개까지만 구매할 수 있습니다.");
      setPaymentStep("order");
      return;
    }

    setSubmitting(true);
    setMessage("");

    const items = selectedItems.map((bread) => ({
      bread_id: bread.id,
      quantity: quantities[bread.id],
    }));

    // 실제 결제는 하지 않고 결제 완료 과정을 시연합니다.
    const { data, error } = await supabase.rpc("create_waiting_order", {
      p_channel: "mobile",
      p_customer_name: trimmedName,
      p_items: items,
    });

    if (error) {
      setMessage("예약 처리에 실패했습니다: " + error.message);
      await loadBreads();
      setSubmitting(false);
      return;
    }

    const result = data as OrderResult;

    if (!result?.success || !result.queue_number || !result.order_id) {
      setMessage("예약 결과를 확인할 수 없습니다. 직원에게 문의해 주세요.");
      setSubmitting(false);
      return;
    }

    try {
      const ahead = await getAheadCount(result.queue_number, getToday());

      const reservedItems: ReservedBread[] = selectedItems.map((bread) => ({
        bread_id: bread.id,
        quantity: quantities[bread.id],
        unit_price: bread.price,
        name: bread.name,
        emoji: bread.emoji,
      }));

      setMyOrder({
        orderId: result.order_id,
        queueNumber: result.queue_number,
        customerName: trimmedName,
        status: result.status || "waiting",
        ahead,
        total: Number(result.total) || totalPrice,
        items: reservedItems,
      });

      setQuantities({});
      setCustomerName("");
      setPaymentStep("order");
      setMessage("모의 결제가 완료되고 예약이 정상적으로 접수되었습니다!");

      await loadBreads();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : "예약은 완료되었지만 대기 정보를 불러오지 못했습니다."
      );
    }

    setSubmitting(false);
  };

  const cancelPayment = () => {
    setPaymentStep("order");
    setMessage("결제 화면에서 돌아왔습니다. 주문 내용을 수정할 수 있습니다.");
  };

  const searchOrder = async () => {
    const name = searchName.trim();

    if (!name) {
      setMessage("예약할 때 입력한 고객 이름을 입력해 주세요.");
      setSearchResults([]);
      return;
    }

    setSearching(true);
    setSearchResults([]);
    setMessage("");

    const { data, error } = await supabase
      .from("waiting_orders")
      .select("id, queue_number, customer_name, status, order_date")
      .eq("customer_name", name)
      .eq("order_date", getToday())
      .order("queue_number", { ascending: false });

    if (error) {
      setMessage("예약 조회 중 오류가 발생했습니다: " + error.message);
      setSearching(false);
      return;
    }

    if (!data || data.length === 0) {
      setMessage("오늘 해당 이름으로 접수된 예약이 없습니다. 이름을 확인해 주세요.");
      setSearching(false);
      return;
    }

    try {
      const { data: breadData, error: breadError } = await supabase
        .from("breads")
        .select("id, name, emoji");

      if (breadError) {
        throw new Error(breadError.message);
      }

      const results: QueueInfo[] = await Promise.all(
        data.map(async (order) => {
          const [ahead, reservationResult] = await Promise.all([
            order.status === "completed"
              ? Promise.resolve(0)
              : getAheadCount(order.queue_number, order.order_date),
            supabase
              .from("reservations")
              .select("bread_id, quantity, unit_price")
              .eq("waiting_order_id", order.id),
          ]);

          if (reservationResult.error) {
            throw new Error(reservationResult.error.message);
          }

          const items: ReservedBread[] = (reservationResult.data || []).map(
            (reservation) => {
              const bread = (breadData || []).find(
                (item) => item.id === reservation.bread_id
              );

              return {
                bread_id: reservation.bread_id,
                quantity: reservation.quantity,
                unit_price: Number(reservation.unit_price) || 0,
                name: bread?.name || "상품 정보 없음",
                emoji: bread?.emoji || "🥐",
              };
            }
          );

          const total = items.reduce(
            (sum, item) => sum + item.quantity * item.unit_price,
            0
          );

          return {
            orderId: order.id,
            queueNumber: order.queue_number,
            customerName: order.customer_name,
            status: order.status,
            ahead,
            total,
            items,
          };
        })
      );

      setSearchResults(results);
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "예약 정보를 조회하지 못했습니다."
      );
    }

    setSearching(false);
  };

  const refreshMyOrder = async () => {
    if (!myOrder) return;

    const { data, error } = await supabase
      .from("waiting_orders")
      .select("status, order_date")
      .eq("id", myOrder.orderId)
      .maybeSingle();

    if (error || !data) {
      setMessage("대기 상태를 새로고침하지 못했습니다.");
      return;
    }

    try {
      const ahead =
        data.status === "completed"
          ? 0
          : await getAheadCount(myOrder.queueNumber, data.order_date);

      setMyOrder((prev) =>
        prev ? { ...prev, status: data.status, ahead } : prev
      );

      setMessage("대기 상태를 새로고침했습니다.");
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "대기 인원을 확인하지 못했습니다."
      );
    }
  };

  const renderOrderDetails = (order: QueueInfo) => (
    <div className="mt-5 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-white p-4">
          <p className="text-sm text-gray-500">내 대기 번호</p>
          <p className="mt-1 text-3xl font-black text-[#493326]">
            {order.queueNumber}번
          </p>
        </div>

        <div className="rounded-xl bg-white p-4">
          <p className="text-sm text-gray-500">내 앞 대기 인원</p>
          <p className="mt-1 text-3xl font-black text-[#a16b43]">
            {order.ahead}명
          </p>
        </div>
      </div>

      <div className="rounded-xl bg-white p-4">
        <p className="text-sm text-gray-500">현재 진행 상태</p>
        <p className="mt-1 text-xl font-black">
          {statusLabel(order.status)}
        </p>
      </div>

      <div className="rounded-xl bg-white p-4">
        <p className="font-bold">예약 상품</p>

        <div className="mt-3 space-y-2">
          {order.items.map((item) => (
            <div
              key={item.bread_id}
              className="flex justify-between gap-3 text-sm"
            >
              <span>
                {item.emoji} {item.name} × {item.quantity}
              </span>

              <strong>
                {(item.unit_price * item.quantity).toLocaleString()}원
              </strong>
            </div>
          ))}
        </div>

        <div className="mt-3 flex justify-between border-t pt-3">
          <span className="text-gray-500">총 상품 금액</span>
          <strong>{order.total.toLocaleString()}원</strong>
        </div>
      </div>
    </div>
  );

  return (
    <main className="min-h-screen bg-[#faf8f4] text-[#342b25]">
      <header className="bg-[#493326] text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
          <div>
            <p className="text-xs tracking-[0.3em] text-[#e9c99f]">
              SUNGSIMDANG
            </p>
            <h1 className="mt-1 text-2xl font-black">성심당 픽업</h1>
          </div>

          <span className="rounded-full bg-white/10 px-4 py-2 text-sm">
            모바일 예약
          </span>
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-5 py-10">
        <div className="mb-8">
          <p className="mb-2 text-sm font-bold text-[#a16b43]">
            SMART BAKERY PICKUP
          </p>

          <h2 className="text-3xl font-black leading-tight md:text-4xl">
            기다림은 줄이고,
            <br />
            맛있는 빵은 미리 예약하세요.
          </h2>

          <p className="mt-4 text-sm text-gray-500">
            원하는 빵을 선택하고 대기 번호를 발급받으세요.
            <br />
            매장에서 번호가 호출되면 예약한 빵을 수령할 수 있습니다.
          </p>
        </div>

        {myOrder && (
          <div className="mb-8 rounded-2xl border border-green-200 bg-green-50 p-6">
            <p className="font-bold text-green-800">
              예약이 완료되었습니다!
            </p>

            <p className="mt-1 text-sm text-gray-600">
              {myOrder.customerName} 고객님
            </p>

            {myOrder.status === "called" ? (
              <div className="mt-4 rounded-xl bg-amber-100 p-4 text-center">
                <p className="text-lg font-black text-amber-900">
                  📢 고객님, 픽업 차례입니다!
                </p>
                <p className="mt-1 text-sm text-amber-800">
                  직원에게 대기 번호를 보여주세요.
                </p>
              </div>
            ) : myOrder.status === "completed" ? (
              <div className="mt-4 rounded-xl bg-green-100 p-4 text-center">
                <p className="font-black text-green-800">
                  수령이 완료되었습니다.
                </p>
              </div>
            ) : null}

            {renderOrderDetails(myOrder)}

            <button
              onClick={refreshMyOrder}
              className="mt-4 w-full rounded-xl border border-green-300 bg-white py-3 font-bold text-green-800"
            >
              대기 상태 새로고침
            </button>

            <p className="mt-3 text-center text-xs text-gray-500">
              모의 선결제 완료 상태입니다. 실제 결제는 발생하지 않았습니다.
            </p>
          </div>
        )}

        {message && (
          <div className="mb-6 rounded-xl border border-[#ead8c5] bg-white p-4 text-sm">
            {message}
          </div>
        )}

        {paymentStep === "order" ? (
          <>
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 className="text-xl font-black">오늘의 판매 빵</h3>
                <p className="mt-1 text-sm text-gray-500">
                  남은 수량을 확인하고 예약하세요.
                </p>
              </div>

              <button
                onClick={loadBreads}
                disabled={loading}
                className="rounded-lg border border-[#d9c9b8] px-4 py-2 text-sm hover:bg-white disabled:opacity-50"
              >
                재고 새로고침
              </button>
            </div>

            {loading ? (
              <div className="rounded-2xl bg-white p-12 text-center text-gray-500">
                빵 정보를 불러오는 중입니다...
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {breads.map((bread) => {
                  const quantity = quantities[bread.id] || 0;
                  const soldOut = bread.stock <= 0;

                  return (
                    <article
                      key={bread.id}
                      className="rounded-2xl border border-[#eee5db] bg-white p-5 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-4">
                          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#f8f1e8] text-4xl">
                            {bread.emoji}
                          </div>

                          <div>
                            <h4 className="text-lg font-black">
                              {bread.name}
                            </h4>

                            <p className="mt-1 text-sm text-gray-500">
                              {bread.description}
                            </p>

                            <p className="mt-2 font-bold">
                              {bread.price.toLocaleString()}원
                            </p>
                          </div>
                        </div>

                        <span
                          className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                            soldOut
                              ? "bg-red-100 text-red-600"
                              : bread.stock <= 5
                                ? "bg-orange-100 text-orange-700"
                                : "bg-green-100 text-green-700"
                          }`}
                        >
                          {soldOut ? "품절" : `잔여 ${bread.stock}개`}
                        </span>
                      </div>

                      <div className="mt-5 flex items-center justify-between border-t border-gray-100 pt-4">
                        <span className="text-sm text-gray-500">
                          예약 수량
                        </span>

                        <div className="flex items-center gap-4">
                          <button
                            onClick={() => changeQuantity(bread.id, -1)}
                            disabled={soldOut || quantity === 0}
                            className="h-9 w-9 rounded-full border disabled:opacity-30"
                          >
                            -
                          </button>

                          <span className="w-5 text-center font-bold">
                            {quantity}
                          </span>

                          <button
                            onClick={() => changeQuantity(bread.id, 1)}
                            disabled={soldOut || quantity >= bread.stock || totalQuantity >= 5}
                            className="h-9 w-9 rounded-full border disabled:opacity-30"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <section className="mt-8 rounded-2xl border border-[#eadfd2] bg-white p-6 shadow-sm">
              <h3 className="text-xl font-black">예약 정보</h3>

              <label className="mt-5 block text-sm font-bold">
                고객 이름
              </label>

              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="이름을 입력해 주세요."
                maxLength={30}
                className="mt-2 w-full rounded-xl border border-gray-200 px-4 py-3 outline-none focus:border-[#a16b43]"
              />

              <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="text-sm font-bold text-amber-900">
                  온라인 예약 구매 제한
                </p>
                <p className="mt-1 text-xs leading-5 text-amber-800">
                  빵 종류와 관계없이 1회 주문당 최대 5개까지 구매할 수 있습니다.
                </p>
                <div className="mt-2 flex justify-between text-sm font-bold text-amber-900">
                  <span>현재 선택 수량</span>
                  <span>{totalQuantity} / 5개</span>
                </div>
              </div>

              <div className="mt-4 flex justify-between text-sm">
                <span className="text-gray-500">선택한 빵 수량</span>
                <strong>{totalQuantity}개</strong>
              </div>

              <div className="mt-3 flex justify-between">
                <span className="text-gray-500">예약 상품 금액</span>
                <strong className="text-xl">
                  {totalPrice.toLocaleString()}원
                </strong>
              </div>

              <button
                onClick={goToPayment}
                disabled={loading || submitting || totalQuantity === 0}
                className="mt-6 w-full rounded-xl bg-[#493326] py-4 font-bold text-white transition hover:bg-[#654735] disabled:cursor-not-allowed disabled:opacity-40"
              >
                주문 확인 및 결제하기
              </button>

              <p className="mt-3 text-center text-xs text-gray-400">
                주문 확인 후 모의 결제 단계를 진행합니다.
              </p>
            </section>
          </>
        ) : (
          <section className="mx-auto max-w-xl rounded-2xl border border-[#eadfd2] bg-white p-6 shadow-sm">
            <div className="text-center">
              <p className="text-sm font-bold tracking-widest text-[#a16b43]">
                ORDER PAYMENT
              </p>

              <h3 className="mt-2 text-2xl font-black">
                주문 및 결제 확인
              </h3>

              <p className="mt-2 text-sm text-gray-500">
                예약 내용을 확인하고 결제 절차를 진행해 주세요.
              </p>
            </div>

            <div className="mt-6 rounded-xl bg-[#faf8f4] p-5">
              <p className="font-bold">주문자 정보</p>
              <p className="mt-2 text-sm text-gray-600">
                {customerName} 고객님
              </p>

              <div className="mt-5 border-t border-[#e8ded3] pt-4">
                <p className="font-bold">주문 상품</p>

                <div className="mt-3 space-y-3">
                  {selectedItems.map((bread) => (
                    <div
                      key={bread.id}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <span>
                        {bread.emoji} {bread.name} × {quantities[bread.id]}
                      </span>

                      <strong>
                        {(
                          bread.price * quantities[bread.id]
                        ).toLocaleString()}
                        원
                      </strong>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-5 flex justify-between border-t border-[#e8ded3] pt-4">
                <span className="font-bold">최종 결제 금액</span>
                <strong className="text-2xl text-[#a16b43]">
                  {totalPrice.toLocaleString()}원
                </strong>
              </div>
            </div>

            <div className="mt-6">
              <h4 className="font-bold">결제 수단 선택</h4>

              <div className="mt-3 grid grid-cols-2 gap-3">
                <button
                  onClick={() => setPaymentMethod("card")}
                  className={`rounded-xl border p-4 text-sm font-bold ${
                    paymentMethod === "card"
                      ? "border-[#493326] bg-[#f8f1e8] text-[#493326]"
                      : "border-gray-200"
                  }`}
                >
                  💳 카드 결제
                </button>

                <button
                  onClick={() => setPaymentMethod("simple")}
                  className={`rounded-xl border p-4 text-sm font-bold ${
                    paymentMethod === "simple"
                      ? "border-[#493326] bg-[#f8f1e8] text-[#493326]"
                      : "border-gray-200"
                  }`}
                >
                  📱 간편 결제
                </button>
              </div>
            </div>

            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="font-bold text-amber-900">
                모의 결제 안내
              </p>

              <p className="mt-2 text-sm leading-6 text-amber-800">
                현재는 서비스 시연을 위한 결제 절차입니다.
                실제 카드 승인이나 계좌 출금은 발생하지 않습니다.
                아래 버튼을 누르면 결제 완료로 처리하고 예약을 확정합니다.
              </p>
            </div>

            <button
              onClick={completeMockPayment}
              disabled={submitting}
              className="mt-6 w-full rounded-xl bg-[#493326] py-4 font-bold text-white transition hover:bg-[#654735] disabled:opacity-50"
            >
              {submitting
                ? "예약 확정 처리 중..."
                : `모의 결제 완료하고 예약하기 · ${totalPrice.toLocaleString()}원`}
            </button>

            <button
              onClick={cancelPayment}
              disabled={submitting}
              className="mt-3 w-full rounded-xl border border-gray-200 py-3 font-bold text-gray-600 disabled:opacity-50"
            >
              이전 화면으로 돌아가기
            </button>
          </section>
        )}

        <section className="mt-10 rounded-2xl border border-[#eadfd2] bg-white p-6">
          <h3 className="text-xl font-black">이름으로 예약 현황 조회</h3>

          <p className="mt-2 text-sm text-gray-500">
            예약할 때 입력한 이름만 입력하면 오늘 접수된 예약을 모두 확인할 수 있습니다.
          </p>

          <div className="mt-5 flex gap-2">
            <input
              value={searchName}
              onChange={(e) => setSearchName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") searchOrder();
              }}
              placeholder="예약자 이름"
              maxLength={30}
              className="min-w-0 flex-1 rounded-xl border border-gray-200 px-4 py-3 outline-none focus:border-[#a16b43]"
            />

            <button
              onClick={searchOrder}
              disabled={searching}
              className="rounded-xl bg-[#493326] px-5 py-3 font-bold text-white disabled:opacity-50"
            >
              {searching ? "조회 중" : "조회"}
            </button>
          </div>

          <p className="mt-3 text-xs text-gray-400">
            동명이인의 예약이 있으면 같은 이름으로 접수된 예약이 함께 표시됩니다.
          </p>

          {searchResults.length > 0 && (
            <div className="mt-5 space-y-5">
              <p className="text-sm font-bold text-gray-600">
                오늘 조회된 예약 {searchResults.length}건
              </p>

              {searchResults.map((order) => (
                <div
                  key={order.orderId}
                  className="rounded-xl bg-[#faf8f4] p-5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="font-bold">
                      {order.customerName} 고객님의 예약
                    </p>
                    <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-[#493326]">
                      대기 {order.queueNumber}번
                    </span>
                  </div>

                  {order.status === "called" && (
                    <div className="mt-3 rounded-xl bg-amber-100 p-4 text-center">
                      <p className="font-black text-amber-900">
                        📢 픽업 차례입니다!
                      </p>
                      <p className="mt-1 text-sm text-amber-800">
                        직원에게 대기 번호를 보여주세요.
                      </p>
                    </div>
                  )}

                  {order.status === "completed" && (
                    <div className="mt-3 rounded-xl bg-green-100 p-4 text-center font-bold text-green-800">
                      수령이 완료된 주문입니다.
                    </div>
                  )}

                  {renderOrderDetails(order)}
                </div>
              ))}
            </div>
          )}
        </section>
      </section>

      <footer className="bg-[#493326] px-5 py-8 text-center text-sm text-white/60">
        SUNGSIMDANG SMART PICKUP SERVICE
        <p className="mt-2">성심당 빵 대기 픽업 서비스</p>
      </footer>
    </main>
  );
}
