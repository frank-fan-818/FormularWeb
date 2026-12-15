import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import SiteCredit from '@/components/SiteCredit';
import './AuthShell.css';

const BrandBadge = () => (
  <>
    <span className="pitwall-mark" aria-hidden="true">
      <svg width="26" height="16" viewBox="0 0 36 22" fill="none">
        <path d="M5.5 2H34.5L31.4 7.2H11.2L8.4 12H2.5L5.5 2Z" fill="#E10600" />
        <path d="M12.6 9.8H29.4L26.5 14.8H15.8L12.6 20H6.8L12.6 9.8Z" fill="#E10600" />
        <path d="M27.6 14.8H33.2L30.1 20H24.5L27.6 14.8Z" fill="currentColor" />
      </svg>
    </span>
    <span className="pitwall-wordmark">
      <span>Frank</span><strong>Pitwall</strong>
    </span>
  </>
);

const AuthFrame = ({ children }: { children: ReactNode }) => (
  <div className="auth-center">
    <section className="auth-center__brand" aria-label="FrankPitwall">
      <div className="auth-center__grid" aria-hidden="true" />
      <div className="auth-center__track" aria-hidden="true"><span /><span /><span /></div>
      <header className="auth-center__brand-header">
        <Link className="auth-center__mark" to="/" aria-label="FrankPitwall — 返回首页">
          <BrandBadge />
        </Link>
      </header>
      <div className="auth-center__brand-copy">
        <h1>The race,<br />from the pitwall.</h1>
      </div>
    </section>

    <section className="auth-center__stage">
      <div className="auth-center__mobile-brand">
        <Link to="/" aria-label="FrankPitwall — 返回首页">
          <BrandBadge />
        </Link>
        <span>PADDOCK PASS</span>
      </div>
      <main className="auth-center__panel">{children}</main>
      <footer className="auth-center__footer">
        <span>游客浏览基础数据 · 登录解锁深度分析</span>
        <Link to="/privacy">隐私说明</Link>
        <Link to="/">选择访问方式</Link>
        <SiteCredit />
      </footer>
    </section>
  </div>
);

export default AuthFrame;
