import type { ReactNode } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, Layers3, ShieldCheck } from "lucide-react";
import { Badge } from "@astryxdesign/core/Badge";
import { AtlasMark } from "@/components/atlas-mark";

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-shell">
      <aside className="auth-visual" aria-label="Atlas Quant platform overview">
        <div className="auth-visual-grid" aria-hidden="true" />
        <div className="auth-brand-row">
          <Link href="/auth/sign-in" className="auth-brand" aria-label="Atlas Quant sign in">
            <span className="auth-brand-mark">
              <AtlasMark size={30} />
            </span>
            <span className="auth-brand-wordmark">
              <strong>ATLAS</strong>
              <small>QUANT</small>
            </span>
          </Link>
          <Badge label="PRIVATE WORKSPACE" variant="neutral" />
        </div>

        <div className="auth-visual-content">
          <p className="auth-visual-kicker">RESEARCH WITH A CLEARER SIGNAL</p>
          <h2>
            Make every market decision <em>traceable.</em>
          </h2>
          <p className="auth-visual-copy">
            A focused workspace for quantitative research, portfolio intelligence
            and risk-aware execution.
          </p>

          <div className="auth-workflow-card">
            <div className="auth-workflow-topline">
              <span>THE ATLAS WORKFLOW</span>
              <span className="auth-workflow-live">
                <span aria-hidden="true" />
                BUILT FOR DISCIPLINE
              </span>
            </div>
            <div className="auth-workflow-graphic" aria-hidden="true">
              <svg viewBox="0 0 520 154" role="presentation" focusable="false">
                <defs>
                  <linearGradient id="atlas-auth-area" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#68c8af" stopOpacity=".24" />
                    <stop offset="100%" stopColor="#68c8af" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d="M0 123H520M0 83H520M0 43H520" stroke="#d7e8e2" strokeOpacity=".11" strokeDasharray="4 8" />
                <path d="M0 112C32 108 39 83 70 91S112 110 141 75 180 71 209 80 250 48 281 60 323 87 353 51 396 42 420 48 477 14 520 24V154H0Z" fill="url(#atlas-auth-area)" />
                <path d="M0 112C32 108 39 83 70 91S112 110 141 75 180 71 209 80 250 48 281 60 323 87 353 51 396 42 420 48 477 14 520 24" fill="none" stroke="#79d2b8" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="420" cy="48" r="4" fill="#e7fff5" stroke="#79d2b8" strokeWidth="2" />
                <circle cx="520" cy="24" r="4" fill="#e7fff5" stroke="#79d2b8" strokeWidth="2" />
              </svg>
            </div>
            <div className="auth-workflow-steps">
              <div><span>01</span><strong>Research</strong></div>
              <div><span>02</span><strong>Validate</strong></div>
              <div><span>03</span><strong>Execute</strong></div>
            </div>
          </div>

          <div className="auth-capability-list">
            <div>
              <span className="auth-capability-icon"><Activity size={17} /></span>
              <span><strong>Market context</strong><small>Live spot data and research signals</small></span>
              <ArrowUpRight size={15} className="auth-capability-arrow" />
            </div>
            <div>
              <span className="auth-capability-icon"><Layers3 size={17} /></span>
              <span><strong>Portfolio intelligence</strong><small>Structured analysis and experiments</small></span>
              <ArrowUpRight size={15} className="auth-capability-arrow" />
            </div>
            <div>
              <span className="auth-capability-icon"><ShieldCheck size={17} /></span>
              <span><strong>Risk controls</strong><small>Explicit approvals and audit boundaries</small></span>
              <ArrowUpRight size={15} className="auth-capability-arrow" />
            </div>
          </div>
        </div>

        <div className="auth-visual-footer">
          <span>ATLAS QUANT</span>
          <span>RESEARCH · RISK · EXECUTION</span>
        </div>
      </aside>

      <section className="auth-panel">
        <div className="auth-panel-topline">
          <span>SECURE ACCESS</span>
          <span><span aria-hidden="true" /> ENCRYPTED CONNECTION</span>
        </div>
        <div className="auth-panel-content">{children}</div>
        <footer className="auth-panel-footer">
          Access is authenticated before workspace permissions are evaluated.
        </footer>
      </section>
    </main>
  );
}
