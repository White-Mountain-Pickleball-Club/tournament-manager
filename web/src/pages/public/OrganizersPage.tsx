import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import {
  contentColStyle,
  ctaPrimaryStyle,
  inkSoft,
  pageH1Style,
  pageSubStyle,
  pageWrapStyle,
  panelStyle,
  sectionH2Style,
} from "../../lib/publicTheme";
import { useAuth } from "../../auth/AuthProvider";
import SiteFooter from "../../components/SiteFooter";
import { bodyStyle, ctaCardStyle } from "../../lib/publicPageParts";

// Public landing for the Home "For organizers" button. Says what organizers
// get before asking them to sign in. Reuses Getting Started's CTA card and
// body styles; no auth UI of its own (the button deep-links to /login).
const BENEFITS: { lead: string; text: string }[] = [
  {
    lead: "Events and pricing.",
    text: "Create tournaments and events with early-bird and tiered pricing.",
  },
  {
    lead: "Registration and payment.",
    text: "Players register, pay online and find partners themselves. Entry fees go straight to your bank account.",
  },
  {
    lead: "Brackets and courts.",
    text: "Generate brackets and assign courts on the day.",
  },
  {
    lead: "People and paperwork.",
    text: "See who is coming, print scorecards, and message your players.",
  },
];

export default function OrganizersPage() {
  const { user } = useAuth();
  return (
    <div style={pageWrapStyle}>
      <div style={contentColStyle(760)}>
        <h1 style={pageH1Style}>Run your tournament, not your inbox</h1>
        <p style={pageSubStyle}>
          bert &amp; erne handles registration, payment and brackets, so you
          can spend the day on the courts.
        </p>

        <div style={ctaCardStyle}>
          <p style={{ ...bodyStyle, margin: 0, flex: 1, minWidth: 220 }}>
            {user
              ? "You’re signed in."
              : "Sign in with your email or Google to get started."}
          </p>
          <div style={ctaActionsStyle}>
            {user ? (
              <Link to="/admin" style={ctaButtonStyle}>
                Go to your dashboard
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  state={{ from: { pathname: "/admin" }, mode: "signin" }}
                  style={ctaButtonStyle}
                >
                  Sign in to run a tournament
                </Link>
                <Link to="/login" state={{ mode: "magic" }} style={linkStyle}>
                  New here? Create an account
                </Link>
              </>
            )}
          </div>
        </div>

        <h2 style={sectionH2Style}>What you get</h2>
        <div style={gridStyle}>
          {BENEFITS.map((b) => (
            <div key={b.lead} style={panelStyle}>
              <p style={{ ...bodyStyle, margin: 0 }}>
                <strong>{b.lead}</strong> {b.text}
              </p>
            </div>
          ))}
        </div>

        <h2 style={{ ...sectionH2Style, marginTop: 28 }}>How to start</h2>
        <p style={bodyStyle}>
          Sign in with your email or Google. If your club is not set up yet,
          ask your platform administrator to add you as an organizer.
        </p>
      </div>
      <SiteFooter />
    </div>
  );
}

const ctaActionsStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "stretch",
  gap: 4,
  flex: "1 1 240px",
};

const ctaButtonStyle: CSSProperties = {
  ...ctaPrimaryStyle,
  boxSizing: "border-box",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  textAlign: "center",
  minHeight: 44,
};

const linkStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: 44,
  fontSize: 14,
  color: inkSoft,
  textDecoration: "underline",
};

const gridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
  gap: 12,
};
