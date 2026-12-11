import React, { useCallback, useEffect, useRef, useState } from 'react';
import { finishLogin, loginStatus, startLogin } from '../api';
import { Me } from '../types';
import Avatar from './Avatar';

interface Props {
  onClose: () => void;
  onLoggedIn: (me: Me) => void;
}

type Step =
  | { kind: 'loading' }
  | { kind: 'pending'; code: string; expiresAt: number }
  | { kind: 'confirmed'; code: string; member: Me }
  | { kind: 'error'; message: string };

const POLL_MS = 2500;

/**
 * Log in with a code: the page shows a 6-digit code (tied to this browser by an httpOnly cookie), the member sends
 * "đn <code>" to the bot in the Zalo group, then confirms "Bạn là X?" here. Closing and reopening keeps the same code.
 */
const LoginDialog = ({ onClose, onLoggedIn }: Props) => {
  const [step, setStep] = useState<Step>({ kind: 'loading' });
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const alive = useRef(true);

  const begin = useCallback(async (fresh: boolean) => {
    setStep({ kind: 'loading' });
    try {
      // a code this browser already asked for (dialog closed and reopened, or the page reloaded) is kept
      const was = fresh ? null : await loginStatus();
      if (was && was.status === 'pending' && was.code && was.expiresAt) return alive.current && setStep({ kind: 'pending', code: was.code, expiresAt: was.expiresAt });
      if (was && was.status === 'confirmed' && was.code && was.member) return alive.current && setStep({ kind: 'confirmed', code: was.code, member: was.member });
      const out = await startLogin();
      if (alive.current) setStep({ kind: 'pending', code: out.code, expiresAt: out.expiresAt });
    } catch (err) {
      if (alive.current) setStep({ kind: 'error', message: err instanceof Error ? err.message : 'Không lấy được mã.' });
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    begin(false);
    return () => { alive.current = false; };
  }, [begin]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // waiting for the bot: check every few seconds, and count down
  const pending = step.kind === 'pending';
  useEffect(() => {
    if (!pending) return undefined;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    const poll = window.setInterval(async () => {
      try {
        const s = await loginStatus();
        if (!alive.current) return;
        if (s.status === 'confirmed' && s.code && s.member) setStep({ kind: 'confirmed', code: s.code, member: s.member });
        else if (s.status === 'expired') setStep({ kind: 'error', message: 'Mã đã hết hạn.' });
      } catch { /* try again on the next tick */ }
    }, POLL_MS);
    return () => { window.clearInterval(tick); window.clearInterval(poll); };
  }, [pending]);

  const finish = async (accept: boolean) => {
    setBusy(true);
    try {
      const out = await finishLogin(accept);
      if (accept && out.me) onLoggedIn(out.me);
      else begin(true);
    } catch (err) {
      setStep({ kind: 'error', message: err instanceof Error ? err.message : 'Không đăng nhập được.' });
    } finally {
      setBusy(false);
    }
  };

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(`đn ${code}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* the code is on screen anyway */ }
  };

  const left = step.kind === 'pending' ? Math.max(0, Math.ceil((step.expiresAt - now) / 1000)) : 0;

  return (
    <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sc-dialog small sc-login-dialog" role="dialog" aria-modal="true" aria-labelledby="sc-login-title">
        <button type="button" className="sc-close" onClick={onClose} aria-label="Đóng"><i className="bx bx-x"></i></button>
        <h2 id="sc-login-title">Đăng nhập</h2>

        {step.kind === 'loading' && <p className="sc-muted"><i className="bx bx-loader-alt bx-spin" aria-hidden="true"></i> Đang lấy mã…</p>}

        {step.kind === 'pending' && (
          <>
            <p className="sc-muted">Vào <b>nhóm Zalo</b> của đội, tag bot rồi nhắn:</p>
            <button type="button" className="sc-login-code" onClick={() => copy(step.code)} aria-label={`Mã đăng nhập ${step.code}, bấm để chép`}>
              <span>đn</span> <b>{step.code.slice(0, 3)} {step.code.slice(3)}</b>
              <small>{copied ? 'Đã chép' : 'Bấm để chép'}</small>
            </button>
            <p className="sc-login-wait" aria-live="polite">
              <i className="bx bx-loader-alt bx-spin" aria-hidden="true"></i> Đang chờ bot xác nhận… còn {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
            </p>
            <p className="sc-login-warn"><i className="bx bx-shield-quarter" aria-hidden="true"></i> Chỉ nhắn mã đang hiện trên máy <b>của bạn</b>. Không nhắn mã hộ người khác: họ sẽ vào web bằng tên bạn.</p>
            <p className="sc-muted sc-login-help">Chưa liên kết Zalo? Nhắn bot “lk zalo &lt;tên hoặc số áo&gt;” rồi nhờ admin duyệt.</p>
          </>
        )}

        {step.kind === 'confirmed' && (
          <>
            <p className="sc-muted">Bot đã nhận mã. Đây có phải bạn không?</p>
            <div className="sc-login-who">
              <Avatar member={step.member} size={56} />
              <b>{step.member.name}</b>
              {step.member.number !== null && <span className="sc-chip">Số {step.member.number}</span>}
            </div>
            <div className="sc-login-actions">
              <button type="button" className="sc-btn" disabled={busy} onClick={() => finish(true)}>Đúng, là tôi</button>
              <button type="button" className="sc-btn ghost" disabled={busy} onClick={() => finish(false)}>Không phải tôi</button>
            </div>
          </>
        )}

        {step.kind === 'error' && (
          <>
            <small className="sc-error" role="alert">{step.message}</small>
            <div className="sc-login-actions">
              <button type="button" className="sc-btn" onClick={() => begin(true)}>Lấy mã mới</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default LoginDialog;
