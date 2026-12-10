import React, { useCallback, useEffect, useRef, useState } from "react";
import { SoccerApiError, fetchState, saveMember, saveState, sendFundReminder, verifyPin, voteTitle } from "./api";
import { Fund, Member, SoccerState } from "./types";
import { currentFund, randomId } from "./utils";
import MembersTab from "./components/MembersTab";
import MemberDetail from "./components/MemberDetail";
import TeamSplitTab from "./components/TeamSplitTab";
import FundTab from "./components/FundTab";
import ScheduleTab from "./components/ScheduleTab";
import VideosTab from "./components/VideosTab";
import TowerTab from "./components/TowerTab";
import SoccerBall from "./components/SoccerBall";
import ThemeSwitch from "./components/ThemeSwitch";
import { useTheme } from "./theme";
import { startSpinningFavicon } from "./spinFavicon";
import "@fontsource/barlow/400";
import "@fontsource/barlow/500";
import "@fontsource/barlow/600";
import "@fontsource/barlow-condensed/600";
import "@fontsource/barlow-condensed/700";
import "@fontsource/barlow-condensed/800";
import "@fontsource/poppins/600";
import "@fontsource/poppins/700";
import "./soccer.scss";
import "./theme.scss";
import "./theme-picker.scss";
import "./theme-sport.scss";
import "./theme-premium.scss";

type Tab = "members" | "split" | "fund" | "schedule" | "videos" | "tower";
const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: "members", label: "Thành viên", icon: "bx-group" },
  { key: "split", label: "Chia đội", icon: "bx-shuffle" },
  { key: "fund", label: "Quỹ", icon: "bx-wallet" },
  { key: "schedule", label: "Lịch đá", icon: "bx-calendar" },
  { key: "videos", label: "Video", icon: "bx-video" },
  { key: "tower", label: "Xây tháp", icon: "bx-buildings" },
];
// The PIN lives in memory only: a reload (or closing the tab) locks the fund again.

/** Removes one member from a fund's waiting list of a month (and drops empty months / the whole map). */
function withoutPending(pending: Fund["pending"], month: string, memberId: string): Fund["pending"] {
  if (!pending || !pending[month]) return pending;
  const left = pending[month].filter((id) => id !== memberId);
  const next = { ...pending };
  if (left.length) next[month] = left; else delete next[month];
  return Object.keys(next).length ? next : undefined;
}

const SoccerPage = () => {
  const [theme, setTheme] = useTheme();
  const [data, setData] = useState<SoccerState | null>(null);
  const [loadError, setLoadError] = useState("");
  const [writable, setWritable] = useState(false);
  const [fundPin, setFundPin] = useState(false);
  const [pin, setPin] = useState("");
  const [tab, setTab] = useState<Tab>("members");
  // match whose "Chia đội" button opened the split tab (seeds the split and the save target)
  const [splitFocus, setSplitFocus] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [toast, setToast] = useState<{
    text: string;
    kind: "ok" | "error";
  } | null>(null);
  const [saving, setSaving] = useState(false);

  // Saves run one at a time; edits made while a save is in flight are sent right after it.
  const dataRef = useRef<SoccerState | null>(null);
  const versionRef = useRef(0);
  const savingRef = useRef(false);
  const dirtyRef = useRef(false);
  // single-member updates run one after another, and never at the same moment as a full save
  const memberBusyRef = useRef(0);
  const memberChain = useRef<Promise<void>>(Promise.resolve());
  // Members, teams and schedule: anyone can edit. Fund: only after unlocking with the PIN.
  const canEdit = writable;
  const fundUnlocked = writable && fundPin && Boolean(pin);

  const notify = useCallback((text: string, kind: "ok" | "error" = "ok") => {
    setToast({ text, kind });
    window.setTimeout(
      () => setToast((t) => (t && t.text === text ? null : t)),
      3500,
    );
  }, []);

  const applyServerState = (state: SoccerState) => {
    dataRef.current = state;
    versionRef.current = state.version;
    setData(state);
  };

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const res = await fetchState();
      applyServerState(res.state);
      setWritable(res.writable);
      setFundPin(res.fundPin);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Không tải được dữ liệu.",
      );
    }
  }, []);

  useEffect(() => {
    document.title = "Giấc Mơ Sân Cỏ";
    load();
  }, [load]);

  // Keep the selected tab in view when the tab bar scrolls (phones).
  useEffect(() => {
    document.querySelector('.sc-tabs button.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [tab]);

  // Stay up to date with changes made elsewhere (the Zalo bot adds "waiting" payments): re-read when the tab gets focus and every 30 s,
  // but never while this page is saving or has edits not sent yet.
  useEffect(() => {
    const refresh = async () => {
      if (document.hidden || savingRef.current || dirtyRef.current || memberBusyRef.current || !dataRef.current) return;
      try {
        const res = await fetchState();
        if (res.state.version !== versionRef.current && !savingRef.current && !dirtyRef.current && !memberBusyRef.current) applyServerState(res.state);
      } catch { /* try again next time */ }
    };
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh); };
  }, []);

  // The tab icon is the ball, spinning.
  useEffect(() => startSpinningFavicon(), []);

  const flush = useCallback(async () => {
    if (savingRef.current) {
      dirtyRef.current = true;
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      while (memberBusyRef.current) await new Promise((ok) => window.setTimeout(ok, 60));
      do {
        dirtyRef.current = false;
        const saved = await saveState(
          dataRef.current!,
          versionRef.current,
          pin,
        );
        versionRef.current = saved.version;
        if (!dirtyRef.current) applyServerState(saved);
      } while (dirtyRef.current);
    } catch (err) {
      if (err instanceof SoccerApiError && err.state) {
        applyServerState(err.state);
        notify(err.message, "error");
      } else {
        if (
          err instanceof SoccerApiError &&
          ["wrong_pin", "pin_locked", "fund_locked"].includes(err.code)
        ) {
          setPin("");
          // ask for the PIN right away instead of only reporting that it is needed
          if (err.code !== "pin_locked" && fundPin) setPinOpen(true);
        }
        notify(
          err instanceof Error
            ? `${err.message} Đang tải lại dữ liệu.`
            : "Lưu thất bại.",
          "error",
        );
        load();
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [pin, fundPin, load, notify]);

  /** Applies a change locally right away, then saves it. */
  const update = useCallback(
    (mutate: (draft: SoccerState) => SoccerState) => {
      if (!dataRef.current || !canEdit) return;
      const next = mutate(dataRef.current);
      dataRef.current = next;
      setData(next);
      flush();
    },
    [canEdit, flush],
  );

  /** Same as update, for fund changes (the server also requires the PIN for these). */
  const updateFund = (mutate: (draft: SoccerState) => SoccerState) => {
    if (fundUnlocked) update(mutate);
  };

  /**
   * Edits ONE member: the change shows right away, and only the fields that changed are sent to /api/soccer-member,
   * so nothing else in the saved data is touched (no full save, no version conflicts with other edits).
   */
  const updateMember = (member: Member) => {
    const current = dataRef.current;
    if (!current || !canEdit) return;
    const before = current.members.find((m) => m.id === member.id);
    if (!before) return;
    const patch: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(before), ...Object.keys(member)]);
    keys.forEach((k) => {
      if (k === "id") return;
      const a = (before as unknown as Record<string, unknown>)[k];
      const b = (member as unknown as Record<string, unknown>)[k];
      if (JSON.stringify(a) !== JSON.stringify(b)) patch[k] = b === undefined ? null : b;
    });
    if (!Object.keys(patch).length) return;
    const next = { ...current, members: current.members.map((m) => (m.id === member.id ? member : m)) };
    dataRef.current = next;
    setData(next);
    memberBusyRef.current += 1;
    memberChain.current = memberChain.current.then(async () => {
      try {
        while (savingRef.current) await new Promise((ok) => window.setTimeout(ok, 60));
        const saved = await saveMember(member.id, patch as Partial<Member>);
        versionRef.current = saved.version;
        const now = dataRef.current;
        if (now) {
          const merged = { ...now, version: saved.version, members: now.members.map((m) => (m.id === saved.member.id ? saved.member : m)) };
          dataRef.current = merged;
          setData(merged);
        }
      } catch (err) {
        notify(err instanceof Error ? `${err.message} Đang tải lại dữ liệu.` : "Lưu thất bại.", "error");
        load();
      } finally {
        memberBusyRef.current -= 1;
      }
    });
  };

  /** Votes (or takes back a vote) for a fun title of one member; the saved member replaces the local one. */
  const voteMemberTitle = async (memberId: string, title: string, on: boolean) => {
    try {
      const saved = await voteTitle(memberId, title, on);
      versionRef.current = saved.version;
      const now = dataRef.current;
      if (now) {
        const merged = { ...now, version: saved.version, members: now.members.map((m) => (m.id === saved.member.id ? saved.member : m)) };
        dataRef.current = merged;
        setData(merged);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Không bầu được.", "error");
    }
  };

  /** Applies a change to one fund (needs the PIN, like every fund change). */
  const updateOneFund = (fundId: string, change: (fund: Fund) => Fund) =>
    updateFund((s) => ({
      ...s,
      funds: s.funds.map((f) =>
        f.id === fundId && f.status === "open" ? change(f) : f,
      ),
    }));

  const togglePaid = (fundId: string, memberId: string, month: string) =>
    updateOneFund(fundId, (f) => {
      const ids = f.payments[month] || [];
      const nextIds = ids.includes(memberId)
        ? ids.filter((id) => id !== memberId)
        : [...ids, memberId];
      const payments = { ...f.payments, [month]: nextIds };
      if (!nextIds.length) delete payments[month];
      return { ...f, payments, pending: withoutPending(f.pending, month, memberId) };
    });

  /** Admin confirms a member who said they paid: they move from "waiting" to the paid list. */
  const confirmPending = (fundId: string, memberId: string, month: string) =>
    updateOneFund(fundId, (f) => {
      const ids = f.payments[month] || [];
      return { ...f, payments: { ...f.payments, [month]: ids.includes(memberId) ? ids : [...ids, memberId] }, pending: withoutPending(f.pending, month, memberId) };
    });

  const rejectPending = (fundId: string, memberId: string, month: string) =>
    updateOneFund(fundId, (f) => ({ ...f, pending: withoutPending(f.pending, month, memberId) }));

  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const createFund = (name: string, startDate: string): string => {
    const id = randomId();
    updateFund((s) => {
      const fee =
        [...s.funds].sort((x, y) => y.startDate.localeCompare(x.startDate))[0]
          ?.fee ?? 100000;
      return {
        ...s,
        funds: [
          ...s.funds,
          {
            id,
            name,
            startDate,
            status: "open",
            fee,
            payments: {},
            expenses: [],
          },
        ],
      };
    });
    notify("Đã tạo quỹ.");
    return id;
  };
  const closeFund = (fundId: string) => {
    updateFund((s) => ({
      ...s,
      funds: s.funds.map((f) =>
        f.id === fundId
          ? {
              ...f,
              status: "closed",
              closedAt: today() < f.startDate ? f.startDate : today(),
            }
          : f,
      ),
    }));
    notify("Đã đóng quỹ, xem lại trong Lịch sử quỹ.");
  };
  const reopenFund = (fundId: string) => {
    updateFund((s) => ({
      ...s,
      funds: s.funds.map((f) => {
        if (f.id !== fundId) return f;
        const { closedAt, ...rest } = f;
        return { ...rest, status: "open" as const };
      }),
    }));
    notify("Đã mở lại quỹ.");
  };
  const editFund = (fundId: string, name: string, startDate: string) => {
    updateFund((s) => ({ ...s, funds: s.funds.map((f) => (f.id === fundId ? { ...f, name, startDate } : f)) }));
    notify('Đã cập nhật quỹ.');
  };
  const deleteFund = (fundId: string) => {
    updateFund((s) => ({
      ...s,
      funds: s.funds.filter((f) => f.id !== fundId),
    }));
    notify("Đã xóa quỹ.");
  };

  const removeMember = (memberId: string) => {
    setOpenId(null);
    update((s) => ({
      ...s,
      members: s.members.filter((m) => m.id !== memberId),
      funds: s.funds.map((f) => ({
        ...f,
        payments: Object.fromEntries(
          Object.entries(f.payments)
            .map(
              ([k, ids]) =>
                [k, ids.filter((id) => id !== memberId)] as [string, string[]],
            )
            .filter(([, ids]) => ids.length),
        ),
      })),
      matches: s.matches.map((m) => ({
        ...m,
        teams: m.teams.map((t) => t.filter((id) => id !== memberId)),
        mvp: m.mvp === memberId ? undefined : m.mvp,
        ...(m.stats ? { stats: Object.fromEntries(Object.entries(m.stats).filter(([id]) => id !== memberId)) } : {}),
        ...(m.attendees
          ? { attendees: m.attendees.filter((id) => id !== memberId) }
          : {}),
      })),
    }));
  };

  const lock = () => {
    setPin("");
    notify("Đã khóa quỹ.");
  };

  // members waiting for the admin to confirm a fund payment (shown on the Quỹ tab)
  const waitingCount = data && fundUnlocked
    ? data.funds.filter((f) => f.status === "open").reduce((sum, f) => sum + Object.entries(f.pending || {}).reduce((n, [month, ids]) => n + ids.filter((id) => !(f.payments[month] || []).includes(id)).length, 0), 0)
    : 0;

  if (!data) {
    return (
      <div className="sc-page">
        <div className="sc-wrap sc-center">
          {loadError ? (
            <div className="sc-panel" role="alert">
              <h2>Không tải được dữ liệu đội bóng</h2>
              <p className="sc-muted">{loadError}</p>
              <button type="button" className="sc-btn" onClick={load}>
                Thử lại
              </button>
            </div>
          ) : (
            <div className="sc-skeleton" aria-label="Đang tải">
              <span></span>
              <span></span>
              <span></span>
              <span></span>
            </div>
          )}
        </div>
      </div>
    );
  }

  const openMember = data.members.find((m) => m.id === openId) || null;
  const activeFund = currentFund(data);

  return (
    <div className="sc-page">
      <header className="sc-header">
        <div className="sc-wrap sc-header-row">
          <div className="sc-title">
            <h1>
              <SoccerBall size={34} />Đội bóng
            </h1>
          </div>
          <nav className="sc-tabs" role="tablist" aria-label="Chức năng">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                className={tab === t.key ? "on" : ""}
                onClick={() => { setSplitFocus(""); setTab(t.key); }}
              >
                <i className={`bx ${t.icon}`} aria-hidden="true"></i>
                {t.label}
                {t.key === "fund" && waitingCount > 0 && <span className="sc-tab-badge" aria-label={`${waitingCount} chờ xác nhận`}>{waitingCount}</span>}
              </button>
            ))}
          </nav>
          <div className="sc-admin">
            {saving && (
              <span className="sc-saving" aria-live="polite">
                <i className="bx bx-loader-alt bx-spin" aria-hidden="true"></i>{" "}
                Đang lưu
              </span>
            )}
            {!writable && <span className="sc-chip">Chế độ xem</span>}
            <ThemeSwitch theme={theme} onChange={setTheme} />
          </div>
        </div>
      </header>

      <main className="sc-wrap sc-main">
        {tab === "members" && (
          <MembersTab
            state={data}
            isAdmin={canEdit}
            onOpen={(m) => setOpenId(m.id)}
            onAdd={(m) => update((s) => ({ ...s, members: [...s.members, m] }))}
            onResetBase={() => {
              update((s) => ({ ...s, members: s.members.map((m) => ({ ...m, goals: 0, assists: 0 })) }));
              notify("Đã xóa số bàn thắng và kiến tạo nhập tay. Từ giờ chỉ tính theo trận.");
            }}
          />
        )}
        {tab === "split" && (
          <TeamSplitTab
            key={splitFocus}
            focusMatchId={splitFocus || undefined}
            state={data}
            isAdmin={canEdit}
            onPosterStyle={(poster) => update((s) => ({ ...s, poster }))}
            onSaveToMatch={(matchId, teams) => {
              update((s) => ({
                ...s,
                matches: s.matches.map((m) =>
                  m.id === matchId ? { ...m, teams } : m,
                ),
              }));
              notify("Đã lưu đội hình vào trận.");
            }}
            onSaveHistory={(teams) => {
              // Dated just past the 3h "upcoming" window so it lands straight in "Đã đá"; the score is filled in there.
              const d = new Date(Date.now() - (3 * 60 + 1) * 60000);
              const pad = (n: number) => String(n).padStart(2, "0");
              const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
              update((s) => ({
                ...s,
                matches: [
                  ...s.matches,
                  {
                    id: randomId(),
                    date,
                    location: "Lưu từ Chia đội",
                    note: "",
                    score: "",
                    teams,
                  },
                ],
              }));
              notify("Đã lưu vào lịch sử đấu. Nhập tỉ số ở tab Lịch đá.");
            }}
          />
        )}
        {tab === "fund" && (
          <FundTab
            state={data}
            isAdmin={fundUnlocked}
            lockState={
              !writable || !fundPin
                ? "disabled"
                : fundUnlocked
                  ? "unlocked"
                  : "locked"
            }
            onUnlock={() => setPinOpen(true)}
            onLock={lock}
            onTogglePaid={togglePaid}
            onConfirmPending={confirmPending}
            onRejectPending={rejectPending}
            onSetFee={(fundId, fee) => {
              updateOneFund(fundId, (f) => ({ ...f, fee }));
              notify("Đã cập nhật tiền quỹ.");
            }}
            onAddExpense={(fundId, e) =>
              updateOneFund(fundId, (f) => ({
                ...f,
                expenses: [...f.expenses, e],
              }))
            }
            onRemoveExpense={(fundId, id) =>
              updateOneFund(fundId, (f) => ({
                ...f,
                expenses: f.expenses.filter((e) => e.id !== id),
              }))
            }
            onCreateFund={createFund}
            onCloseFund={closeFund}
            onReopenFund={reopenFund}
            onDeleteFund={deleteFund} onEditFund={editFund}
            onRemindFund={async (fundId) => {
              try {
                await sendFundReminder(fundId, pin);
                notify("Đã gửi nhắc đóng quỹ vào nhóm Zalo.");
              } catch (e) {
                notify(e instanceof Error ? e.message : "Không gửi được.", "error");
              }
            }}
          />
        )}
        {tab === "schedule" && (
          <ScheduleTab
            state={data}
            onOpenVideos={() => setTab("videos")}
            onOpenSplit={(id) => { setSplitFocus(id); setTab("split"); }}
            isAdmin={canEdit}
            onAdd={(m) => {
              update((s) => ({ ...s, matches: [...s.matches, m] }));
              notify("Đã tạo trận.");
            }}
            onUpdate={(match) =>
              update((s) => ({
                ...s,
                matches: s.matches.map((m) => (m.id === match.id ? match : m)),
              }))
            }
            onRemove={(id) =>
              update((s) => ({
                ...s,
                matches: s.matches.filter((m) => m.id !== id),
              }))
            }
            onAddVenue={(v) => update((s) => ({ ...s, venues: [...s.venues, v] }))}
            onUpdateVenue={(v) => update((s) => ({ ...s, venues: s.venues.map((x) => (x.id === v.id ? v : x)) }))}
            onRemoveVenue={(id) => update((s) => ({ ...s, venues: s.venues.filter((x) => x.id !== id) }))}
          />
        )}
        {tab === "tower" && <TowerTab />}
        {tab === "videos" && (
          <VideosTab
            state={data}
            canEdit={canEdit}
            onAdd={(v) => {
              update((s) => ({ ...s, videos: [...s.videos, v] }));
              notify("Đã thêm video.");
            }}
            onUpdate={(v) =>
              update((s) => ({ ...s, videos: s.videos.map((x) => (x.id === v.id ? v : x)) }))
            }
            onRemove={(id) => {
              update((s) => ({ ...s, videos: s.videos.filter((x) => x.id !== id) }));
              notify("Đã xóa video.");
            }}
          />
        )}
      </main>

      {openMember && (
        <MemberDetail
          key={openMember.id}
          member={openMember}
          state={data}
          isAdmin={canEdit}
          fundUnlocked={fundUnlocked}
          onChange={updateMember}
          onVoteTitle={voteMemberTitle}
          onTogglePaid={(memberId, month) =>
            activeFund && togglePaid(activeFund.id, memberId, month)
          }
          onRemove={removeMember}
          onClose={() => setOpenId(null)}
        />
      )}

      {pinOpen && (
        <PinDialog
          onClose={() => setPinOpen(false)}
          onSuccess={(value) => {
            setPin(value);
            setPinOpen(false);
            notify("Đã mở khóa quỹ.");
          }}
        />
      )}

      {toast && (
        <div className={`sc-toast ${toast.kind}`} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
};

const PinDialog = ({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: (pin: string) => void;
}) => {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) {
      setError("Nhập mã PIN.");
      return;
    }
    setBusy(true);
    try {
      await verifyPin(value.trim());
      onSuccess(value.trim());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không kiểm tra được mã PIN.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="sc-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        className="sc-dialog small"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sc-pin-title"
        onSubmit={submit}
        noValidate
      >
        <button
          type="button"
          className="sc-close"
          onClick={onClose}
          aria-label="Đóng"
        >
          <i className="bx bx-x"></i>
        </button>
        <h2 id="sc-pin-title">Mở khóa quỹ</h2>
        <p className="sc-muted">
          Nhập mã PIN để đánh dấu đóng quỹ, đổi tiền quỹ và ghi khoản chi.
        </p>
        <label className="sc-field">
          <span>Mã PIN</span>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            value={value}
            aria-label="Mã PIN"
            onChange={(e) => {
              setValue(e.target.value);
              setError("");
            }}
          />
        </label>
        {error && (
          <small className="sc-error" role="alert">
            {error}
          </small>
        )}
        <button type="submit" className="sc-btn" disabled={busy}>
          {busy ? "Đang kiểm tra" : "Mở khóa"}
        </button>
      </form>
    </div>
  );
};

export default SoccerPage;
