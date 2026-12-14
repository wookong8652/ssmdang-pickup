
"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type Bread = {
  id: number;
  name: string;
  price: number;
  emoji: string | null;
};

type Batch = {
  bread_id: number;
  produced_quantity: number;
  remaining_quantity: number;
};

type WaitingOrder = {
  id: number;
  queue_number: number;
  customer_name: string;
  channel: string;
  status: string;
  order_date: string;
};

type Reservation = {
  waiting_order_id: number;
  bread_id: number;
  quantity: number;
  unit_price: number;
  created_at: string;
};

type Tab = "queue" | "stock" | "closing";

const STATUS: Record<string, string> = {
  waiting: "대기",
  called: "호출",
  completed: "수령 완료",
};

export default function AdminPage() {
  const [breads, setBreads] = useState<Bread[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [orders, setOrders] = useState<WaitingOrder[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<Tab>("queue");
  const [expandedOrder, setExpandedOrder] = useState<number | null>(null);
  const [todayDate, setTodayDate] = useState("");

  // 날짜 계산은 렌더링 중 실행하지 않고 loadData에서 실행한다.
  const getToday = () => {
    return new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  };

  const getTodayRange = (date: string) => {
    const startDate = new Date(`${date}T00:00:00+09:00`);

    return {
      start: startDate.toISOString(),
      end: new Date(
        startDate.getTime() + 24 * 60 * 60 * 1000
      ).toISOString(),
    };
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setMessage("");

    try {
      const currentDate = getToday();

      setTodayDate(currentDate);

      const { start, end } = getTodayRange(currentDate);

      const [
        breadResult,
        batchResult,
        orderResult,
        reservationResult,
      ] = await Promise.all([
        supabase
          .from("breads")
          .select("id, name, price, emoji")
          .order("id"),

        supabase
          .from("production_batches")
          .select("bread_id, produced_quantity, remaining_quantity")
          .eq("production_date", currentDate)
          .eq("is_active", true),

        supabase
          .from("waiting_orders")
          .select(
            "id, queue_number, customer_name, channel, status, order_date"
          )
          .eq("order_date", currentDate)
          .order("queue_number", { ascending: true }),

        supabase
          .from("reservations")
          .select(
            "waiting_order_id, bread_id, quantity, unit_price, created_at"
          )
          .gte("created_at", start)
          .lt("created_at", end),
      ]);

      const error =
        breadResult.error ||
        batchResult.error ||
        orderResult.error ||
        reservationResult.error;

      if (error) {
        setMessage("데이터 조회 실패: " + error.message);
        return;
      }

      setBreads(breadResult.data || []);
      setBatches(batchResult.data || []);
      setOrders(orderResult.data || []);
      setReservations(reservationResult.data || []);

      setQuantities((prev) => {
        const next = { ...prev };

        (breadResult.data || []).forEach((bread) => {
          const batch = (batchResult.data || []).find(
            (item) => item.bread_id === bread.id
          );

          next[bread.id] =
            batch?.produced_quantity ?? next[bread.id] ?? 0;
        });

        return next;
      });
    } catch (error) {
      setMessage(
        "데이터 조회 중 오류가 발생했습니다: " +
          (error instanceof Error ? error.message : "알 수 없는 오류")
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateStatus = async (
    orderId: number,
    nextStatus: string
  ) => {
    setBusy(true);
    setMessage("");

    const { error } = await supabase.rpc("update_order_status", {
      p_order_id: orderId,
      p_status: nextStatus,
    });

    if (error) {
      setMessage("상태 변경 실패: " + error.message);
    } else {
      setMessage("대기 상태가 변경되었습니다.");
      await loadData();
    }

    setBusy(false);
  };

  const getReservedQuantity = (breadId: number) =>
    reservations
      .filter((item) => item.bread_id === breadId)
      .reduce((sum, item) => sum + item.quantity, 0);

  const saveProduction = async (breadId: number) => {
    const quantity = quantities[breadId];
    const reserved = getReservedQuantity(breadId);

    if (!Number.isInteger(quantity) || quantity < 0) {
      setMessage("생산 수량은 0 이상의 정수로 입력해 주세요.");
      return;
    }

    if (reserved > 0) {
      setMessage(
        "이미 예약된 빵입니다. 기존 RPC 함수는 잔여 재고를 생산량으로 초기화하므로 생산량을 다시 등록할 수 없습니다."
      );
      return;
    }

    setBusy(true);
    setMessage("");

    const { error } = await supabase.rpc("set_production_quantity", {
      p_bread_id: breadId,
      p_quantity: quantity,
    });

    if (error) {
      setMessage("생산량 등록 실패: " + error.message);
    } else {
      setMessage("생산량이 등록되었습니다.");
      await loadData();
    }

    setBusy(false);
  };

  const getOrderReservations = (orderId: number) =>
    reservations.filter(
      (reservation) => reservation.waiting_order_id === orderId
    );

  const getBreadName = (breadId: number) =>
    breads.find((bread) => bread.id === breadId);

  const waitingOrders = orders.filter(
    (order) => order.status === "waiting"
  );

  const calledOrders = orders.filter(
    (order) => order.status === "called"
  );

  const completedOrders = orders.filter(
    (order) => order.status === "completed"
  );

  const mobileOrders = orders.filter(
    (order) => order.channel !== "onsite"
  );

  const onsiteOrders = orders.filter(
    (order) => order.channel === "onsite"
  );

  const channelName = (channel: string) =>
    channel === "onsite" ? "현장 접수" : "모바일 예약";

  const channelStyle = (channel: string) =>
    channel === "onsite"
      ? "bg-orange-100 text-orange-800"
      : "bg-blue-100 text-blue-800";

  const statusStyle = (status: string) => {
    if (status === "called") return "bg-amber-100 text-amber-800";
    if (status === "completed") return "bg-green-100 text-green-800";
    return "bg-slate-100 text-slate-700";
  };

  const getOrderTotal = (orderId: number) =>
    getOrderReservations(orderId).reduce(
      (sum, item) => sum + item.quantity * Number(item.unit_price),
      0
    );

  const getOrderQuantity = (orderId: number) =>
    getOrderReservations(orderId).reduce(
      (sum, item) => sum + item.quantity,
      0
    );

  const totalReserved = reservations.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  const totalRevenue = reservations.reduce(
    (sum, item) =>
      sum + item.quantity * Number(item.unit_price),
    0
  );

  const totalProduced = batches.reduce(
    (sum, item) => sum + item.produced_quantity,
    0
  );

  const totalRemaining = batches.reduce(
    (sum, item) => sum + item.remaining_quantity,
    0
  );

  return (
    <main className="min-h-screen bg-slate-100 text-slate-800">
      <header className="bg-slate-950 px-5 py-7 text-white">
        <div className="mx-auto max-w-6xl">
          <p className="text-sm font-semibold tracking-widest text-amber-300">
            SUNGSIMDANG PICKUP
          </p>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-3xl font-black">
                운영자 대시보드
              </h1>
              <p className="mt-2 text-sm text-slate-300">
                매장 운영 및 대기 현황 통합 관리
              </p>
            </div>

            <button
              onClick={loadData}
              disabled={loading}
              className="rounded-xl bg-white px-4 py-3 font-bold text-slate-900 disabled:opacity-50"
            >
              ↻ 새로고침
            </button>
          </div>

          <p className="mt-4 text-sm text-slate-400">
            운영일: {todayDate || "날짜 확인 중"}
          </p>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
        {message && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
            {message}
          </div>
        )}

        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            {
              label: "전체 접수",
              value: orders.length,
              color: "text-slate-900",
            },
            {
              label: "모바일 예약",
              value: mobileOrders.length,
              color: "text-blue-700",
            },
            {
              label: "현장 접수",
              value: onsiteOrders.length,
              color: "text-orange-700",
            },
            {
              label: "대기 고객",
              value: waitingOrders.length,
              color: "text-amber-700",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-2xl bg-white p-5 shadow-sm"
            >
              <p className="text-sm text-slate-500">
                {item.label}
              </p>
              <p className={`mt-2 text-3xl font-black ${item.color}`}>
                {item.value}
                <span className="ml-1 text-base font-normal">명</span>
              </p>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-3 gap-3">
          <div className="rounded-xl bg-white p-4 text-center shadow-sm">
            <p className="text-xs text-slate-500">호출 중</p>
            <p className="mt-2 text-2xl font-black text-amber-600">
              {calledOrders.length}
            </p>
          </div>
          <div className="rounded-xl bg-white p-4 text-center shadow-sm">
            <p className="text-xs text-slate-500">수령 완료</p>
            <p className="mt-2 text-2xl font-black text-green-700">
              {completedOrders.length}
            </p>
          </div>
          <div className="rounded-xl bg-white p-4 text-center shadow-sm">
            <p className="text-xs text-slate-500">예약 빵 수량</p>
            <p className="mt-2 text-2xl font-black text-slate-900">
              {totalReserved}
            </p>
          </div>
        </section>

        <nav className="grid grid-cols-3 gap-2 rounded-xl bg-white p-2 shadow-sm">
          {[
            { id: "queue", label: "통합 대기열" },
            { id: "stock", label: "생산량 관리" },
            { id: "closing", label: "영업 마감" },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id as Tab)}
              className={`rounded-lg py-3 text-sm font-bold ${
                tab === item.id
                  ? "bg-slate-950 text-white"
                  : "text-slate-500 hover:bg-slate-100"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {loading ? (
          <div className="rounded-2xl bg-white p-12 text-center">
            데이터를 불러오는 중입니다...
          </div>
        ) : (
          <>
            {tab === "queue" && (
              <section className="rounded-2xl bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-black">
                      통합 대기열
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      모바일과 현장 접수를 하나의 대기열로 관리합니다.
                    </p>
                  </div>

                  <div className="flex gap-2 text-xs font-bold">
                    <span className="rounded-full bg-blue-100 px-3 py-2 text-blue-800">
                      모바일 {mobileOrders.length}
                    </span>
                    <span className="rounded-full bg-orange-100 px-3 py-2 text-orange-800">
                      현장 {onsiteOrders.length}
                    </span>
                  </div>
                </div>

                {orders.length === 0 ? (
                  <p className="py-10 text-center text-slate-400">
                    현재 등록된 대기 고객이 없습니다.
                  </p>
                ) : (
                  <div className="mt-5 space-y-3">
                    {orders.map((order) => {
                      const orderItems = getOrderReservations(order.id);
                      const expanded = expandedOrder === order.id;

                      return (
                        <div
                          key={order.id}
                          className="overflow-hidden rounded-xl border border-slate-200"
                        >
                          <div className="flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between">
                            <div className="flex min-w-0 items-center gap-4">
                              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xl font-black">
                                {order.queue_number}
                              </div>

                              <div className="min-w-0">
                                <p className="font-bold">
                                  {order.customer_name || "고객"}
                                </p>

                                <div className="mt-2 flex flex-wrap gap-2">
                                  <span
                                    className={`rounded-full px-3 py-1 text-xs font-bold ${channelStyle(
                                      order.channel
                                    )}`}
                                  >
                                    {channelName(order.channel)}
                                  </span>

                                  <span
                                    className={`rounded-full px-3 py-1 text-xs font-bold ${statusStyle(
                                      order.status
                                    )}`}
                                  >
                                    {STATUS[order.status] || order.status}
                                  </span>
                                </div>

                                <p className="mt-2 text-xs text-slate-500">
                                  예약 상품 {getOrderQuantity(order.id)}개 ·{" "}
                                  {getOrderTotal(order.id).toLocaleString()}원
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-2">
                              <button
                                onClick={() =>
                                  setExpandedOrder(
                                    expanded ? null : order.id
                                  )
                                }
                                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold"
                              >
                                {expanded ? "상품 접기" : "상품 확인"}
                              </button>

                              {order.status === "waiting" && (
                                <button
                                  disabled={busy}
                                  onClick={() =>
                                    updateStatus(order.id, "called")
                                  }
                                  className="rounded-lg bg-amber-500 px-4 py-2 font-bold text-white disabled:opacity-40"
                                >
                                  고객 호출
                                </button>
                              )}

                              {order.status === "called" && (
                                <button
                                  disabled={busy}
                                  onClick={() =>
                                    updateStatus(order.id, "completed")
                                  }
                                  className="rounded-lg bg-green-700 px-4 py-2 font-bold text-white disabled:opacity-40"
                                >
                                  수령 완료
                                </button>
                              )}

                              {order.status === "completed" && (
                                <span className="rounded-lg bg-green-100 px-4 py-2 font-bold text-green-800">
                                  ✓ 수령 완료
                                </span>
                              )}
                            </div>
                          </div>

                          {expanded && (
                            <div className="border-t bg-slate-50 p-4">
                              <p className="mb-3 text-sm font-black">
                                {order.queue_number}번 고객 예약 상품
                              </p>

                              {orderItems.length === 0 ? (
                                <p className="text-sm text-slate-500">
                                  예약 상품 정보가 없습니다.
                                </p>
                              ) : (
                                <div className="space-y-2">
                                  {orderItems.map((item, index) => {
                                    const bread = getBreadName(item.bread_id);

                                    return (
                                      <div
                                        key={`${item.bread_id}-${index}`}
                                        className="flex justify-between gap-3 rounded-lg bg-white p-3 text-sm"
                                      >
                                        <span>
                                          {bread?.emoji || "🥐"}{" "}
                                          {bread?.name || "상품 정보 없음"} ×{" "}
                                          {item.quantity}개
                                        </span>
                                        <strong>
                                          {(
                                            item.quantity *
                                            Number(item.unit_price)
                                          ).toLocaleString()}
                                          원
                                        </strong>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              <div className="mt-3 flex justify-between border-t pt-3 text-sm">
                                <span className="text-slate-500">
                                  총 상품 금액
                                </span>
                                <strong>
                                  {getOrderTotal(order.id).toLocaleString()}원
                                </strong>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {tab === "stock" && (
              <section className="rounded-2xl bg-white p-5 shadow-sm">
                <h2 className="text-xl font-black">
                  빵별 생산량 관리
                </h2>

                <p className="mt-2 text-sm text-slate-500">
                  생산량을 등록하고 남은 재고를 확인합니다.
                </p>

                <div className="mt-5 space-y-4">
                  {breads.map((bread) => {
                    const batch = batches.find(
                      (item) => item.bread_id === bread.id
                    );

                    const reserved = getReservedQuantity(bread.id);
                    const remaining = batch?.remaining_quantity ?? 0;
                    const produced = batch?.produced_quantity ?? 0;
                    const hasReservations = reserved > 0;

                    return (
                      <div
                        key={bread.id}
                        className="rounded-xl border p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-bold">
                              {bread.emoji || "🥐"} {bread.name}
                            </p>
                            <p className="mt-1 text-sm text-slate-500">
                              생산 {produced}개 · 예약 {reserved}개 · 잔여{" "}
                              {remaining}개
                            </p>
                          </div>

                          <span
                            className={`rounded-full px-3 py-1 text-xs font-bold ${
                              remaining > 0
                                ? "bg-green-100 text-green-800"
                                : "bg-red-100 text-red-800"
                            }`}
                          >
                            {remaining > 0 ? "판매 가능" : "품절"}
                          </span>
                        </div>

                        <div className="mt-4 flex gap-2">
                          <input
                            type="number"
                            min="0"
                            value={quantities[bread.id] ?? 0}
                            disabled={hasReservations}
                            onChange={(e) =>
                              setQuantities((prev) => ({
                                ...prev,
                                [bread.id]: Number(e.target.value),
                              }))
                            }
                            className="min-w-0 flex-1 rounded-lg border p-3 disabled:bg-slate-100 disabled:text-slate-400"
                          />

                          <button
                            disabled={busy || hasReservations}
                            onClick={() => saveProduction(bread.id)}
                            className="rounded-lg bg-slate-950 px-5 font-bold text-white disabled:opacity-40"
                          >
                            등록
                          </button>
                        </div>

                        {hasReservations && (
                          <p className="mt-3 text-xs text-orange-700">
                            예약된 상품이 있어 생산량 재등록을 잠시 제한합니다.
                            재고 초기화를 방지하기 위한 안전 조치입니다.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {tab === "closing" && (
              <section className="space-y-5">
                <div className="rounded-2xl bg-white p-5 shadow-sm">
                  <h2 className="text-xl font-black">
                    당일 영업 현황
                  </h2>

                  <p className="mt-2 text-sm text-slate-500">
                    {todayDate || "날짜 확인 중"} 기준
                  </p>

                  <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
                    {[
                      { label: "전체 접수", value: orders.length },
                      { label: "모바일 예약", value: mobileOrders.length },
                      { label: "현장 접수", value: onsiteOrders.length },
                      { label: "수령 완료", value: completedOrders.length },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="rounded-xl bg-slate-100 p-4 text-center"
                      >
                        <p className="text-xs text-slate-500">
                          {item.label}
                        </p>
                        <p className="mt-2 text-2xl font-black">
                          {item.value}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl bg-white p-5 shadow-sm">
                    <p className="text-sm text-slate-500">
                      전체 생산 수량
                    </p>
                    <p className="mt-2 text-3xl font-black">
                      {totalProduced}개
                    </p>
                  </div>

                  <div className="rounded-2xl bg-white p-5 shadow-sm">
                    <p className="text-sm text-slate-500">
                      현재 남은 재고
                    </p>
                    <p className="mt-2 text-3xl font-black text-green-700">
                      {totalRemaining}개
                    </p>
                  </div>

                  <div className="rounded-2xl bg-white p-5 shadow-sm">
                    <p className="text-sm text-slate-500">
                      예약 상품 수량
                    </p>
                    <p className="mt-2 text-3xl font-black">
                      {totalReserved}개
                    </p>
                  </div>

                  <div className="rounded-2xl bg-white p-5 shadow-sm">
                    <p className="text-sm text-slate-500">
                      예약 상품 금액 합계
                    </p>
                    <p className="mt-2 text-3xl font-black">
                      {totalRevenue.toLocaleString()}원
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-white p-5 shadow-sm">
                  <h3 className="text-xl font-black">
                    빵별 당일 예약 현황
                  </h3>

                  <p className="mt-1 text-sm text-slate-500">
                    예약 테이블 기준으로 집계합니다.
                  </p>

                  <div className="mt-5 space-y-4">
                    {breads.map((bread) => {
                      const reserved = getReservedQuantity(bread.id);
                      const batch = batches.find(
                        (item) => item.bread_id === bread.id
                      );

                      const produced = batch?.produced_quantity ?? 0;
                      const percentage =
                        produced > 0
                          ? Math.min(100, (reserved / produced) * 100)
                          : 0;

                      return (
                        <div
                          key={bread.id}
                          className="rounded-xl border p-4"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-bold">
                              {bread.emoji || "🥐"} {bread.name}
                            </p>
                            <p className="text-xl font-black">
                              {reserved}개 예약
                            </p>
                          </div>

                          <div className="mt-3 h-3 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-amber-500"
                              style={{ width: `${percentage}%` }}
                            />
                          </div>

                          <p className="mt-2 text-xs text-slate-500">
                            생산량 {produced}개 · 예약량 {reserved}개 · 잔여량{" "}
                            {batch?.remaining_quantity ?? 0}개
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-5 rounded-xl bg-amber-50 p-4">
                    <p className="text-sm font-bold text-amber-900">
                      전체 빵 예약 수량
                    </p>
                    <p className="mt-2 text-3xl font-black text-amber-900">
                      {totalReserved}
                      <span className="ml-1 text-base">개</span>
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-white p-5 shadow-sm">
                  <h3 className="text-xl font-black">
                    대기 번호별 최종 상태
                  </h3>

                  <div className="mt-4 space-y-2">
                    {orders.map((order) => (
                      <div
                        key={order.id}
                        className="flex flex-wrap items-center justify-between gap-3 border-b py-3 text-sm"
                      >
                        <div>
                          <span className="font-bold">
                            {order.queue_number}번
                          </span>
                          {" · "}
                          {order.customer_name}

                          <span
                            className={`ml-2 inline-block rounded-full px-2 py-1 text-xs font-bold ${channelStyle(
                              order.channel
                            )}`}
                          >
                            {channelName(order.channel)}
                          </span>

                          <p className="mt-1 text-xs text-slate-500">
                            예약 {getOrderQuantity(order.id)}개 ·{" "}
                            {getOrderTotal(order.id).toLocaleString()}원
                          </p>
                        </div>

                        <span
                          className={`rounded-full px-3 py-1 font-bold ${statusStyle(
                            order.status
                          )}`}
                        >
                          {STATUS[order.status] || order.status}
                        </span>
                      </div>
                    ))}

                    {orders.length === 0 && (
                      <p className="py-6 text-center text-slate-400">
                        당일 접수 내역이 없습니다.
                      </p>
                    )}
                  </div>
                </div>
              </section>
            )}
          </>
        )}

        <div className="flex flex-wrap gap-3">
          <a
            href="/"
            className="flex-1 rounded-xl border bg-white p-4 text-center font-bold"
          >
            손님 화면
          </a>

          <a
            href="/staff"
            className="flex-1 rounded-xl border bg-white p-4 text-center font-bold"
          >
            직원 화면
          </a>
        </div>
      </div>
    </main>
  );
}
