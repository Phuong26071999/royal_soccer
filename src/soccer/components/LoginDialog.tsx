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
  /** deadline: on THIS device's clock (now + seconds left from the server), so a clock that is off does not matter */
  | { kind: 'pending'; code: string; deadline: number; total: number }
  | { kind: 'confirmed'; code: string; member: Me }
  | { kind: 'error'; message: string };

const POLL_MS = 2500;

/**
 * Log in with a code: the page shows a 6-digit code (tied to this browser by an httpOnly cookie), the member sends
 * "login <code>" to the bot in the Zalo group, and once the bot confirms the page logs in right away. Closing and reopening keeps the same code.
 */
const LoginDialog = ({ onClose, onLoggedIn }: Props) => {
  const [step, setStep] = useState<Step>({ kind: 'loading' });
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState(false);
  const alive = useRef(true);

  const begin = useCallback(async (fresh: boolean) => {
    setStep({ kind: 'loading' });
    try {
      // a code this browser already asked for (dialog closed and reopened, or the page reloaded) is kept
      const was = fresh ? null : await loginStatus();
      if (was && was.status === 'pending' && was.code && was.expiresIn) { if (alive.current) { setNow(Date.now()); setStep({ kind: 'pending', code: was.code, deadline: Date.now() + was.expiresIn * 1000, total: was.expiresIn }); } return; }
      if (was && was.status === 'confirmed' && was.code && was.member) return alive.current && setStep({ kind: 'confirmed', code: was.code, member: was.member });
      const out = await startLogin();
      if (alive.current) { setNow(Date.now()); setStep({ kind: 'pending', code: out.code, deadline: Date.now() + out.expiresIn * 1000, total: out.expiresIn }); }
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

  // the bot confirmed the code: log in right away, no "is this you?" question
  const finishing = useRef(false);
  const confirmed = step.kind === 'confirmed';
  useEffect(() => {
    if (!confirmed || finishing.current) return;
    finishing.current = true;
    (async () => {
      try {
        const out = await finishLogin(true);
        if (!alive.current) return;
        if (out.me) onLoggedIn(out.me);
        else setStep({ kind: 'error', message: 'Không đăng nhập được.' });
      } catch (err) {
        if (alive.current) setStep({ kind: 'error', message: err instanceof Error ? err.message : 'Không đăng nhập được.' });
      } finally {
        finishing.current = false;
      }
    })();
  }, [confirmed, onLoggedIn]);

  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(`login ${code}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* the code is on screen anyway */ }
  };

  const left = step.kind === 'pending' ? Math.max(0, Math.ceil((step.deadline - now) / 1000)) : 0;
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  return (
    <div className="sc-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sc-dialog small sc-login-dialog" role="dialog" aria-modal="true" aria-labelledby="sc-login-title">
        <button type="button" className="sc-close" onClick={onClose} aria-label="Đóng"><i className="bx bx-x"></i></button>
        <h2 id="sc-login-title">Đăng nhập</h2>

        {step.kind === 'loading' && (
          <p className="sc-login-status"><i className="bx bx-loader-alt bx-spin" aria-hidden="true"></i><span>Đang lấy mã…</span></p>
        )}

        {step.kind === 'pending' && (
          <>
            <p className="sc-login-lead">Vào <b>nhóm Zalo</b> của đội, tag bot rồi nhắn mã này:</p>
            <button type="button" className="sc-login-code" onClick={() => copy(step.code)} aria-label={`Mã đăng nhập ${step.code}, bấm để chép`}>
              <span className="sc-login-code-text"><span>login</span><b>{step.code.slice(0, 3)} {step.code.slice(3)}</b></span>
              <span className={`sc-login-copy${copied ? ' done' : ''}`}>
                <i className={`bx ${copied ? 'bx-check' : 'bx-copy'}`} aria-hidden="true"></i>{copied ? 'Đã chép' : 'Chép'}
              </span>
            </button>
            <div className="sc-login-wait" aria-live="polite">
              <span><i className="bx bx-loader-alt bx-spin" aria-hidden="true"></i> Đang chờ bot xác nhận</span>
              <span className={`sc-login-clock${left <= 30 ? ' low' : ''}`}>{clock}</span>
            </div>
            <div className="sc-login-bar" aria-hidden="true"><span style={{ width: `${step.total ? (left / step.total) * 100 : 0}%` }}></span></div>
          </>
        )}

        {step.kind === 'confirmed' && (
          <>
            <div className="sc-login-who">
              <Avatar member={step.member} size={64} />
              <div>
                <b>{step.member.name}</b>
                {step.member.number !== null && <span>Áo số {step.member.number}</span>}
              </div>
            </div>
            <p className="sc-login-status"><i className="bx bx-loader-alt bx-spin" aria-hidden="true"></i><span>Đang đăng nhập…</span></p>
          </>
        )}

        {step.kind === 'error' && (
          <>
            <p className="sc-login-status error" role="alert"><i className="bx bx-error-circle" aria-hidden="true"></i><span>{step.message}</span></p>
            <div className="sc-login-actions">
              <button type="button" className="sc-btn" onClick={() => begin(true)}><i className="bx bx-refresh" aria-hidden="true"></i>Lấy mã mới</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default LoginDialog;
