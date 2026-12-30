import { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { bodyFontStack } from "../../lib/publicTheme";

// /s/:slug — counts the click and sends the visitor to wherever the shortcut
// points now. A turned-off shortcut lands on its tournament page (decided in
// the database); an unknown name goes to the site home. Never an error page.
export default function ShareLinkRedirectPage() {
  const { slug } = useParams<{ slug: string }>();
  const [target, setTarget] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      const { data, error } = await supabase.rpc("follow_share_link", { p_slug: slug ?? "" });
      if (!live) return;
      if (error) {
        console.warn("follow_share_link failed", error.message);
        setFailed(true);
        return;
      }
      setTarget(data && data.startsWith("/t/") ? data : "/");
    })();
    const timer = window.setTimeout(() => setSlow(true), 4000);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [slug, attempt]);

  if (target) return <Navigate to={target} replace />;
  if (failed) {
    return (
      <div role="alert" style={{ padding: 32, textAlign: "center", fontFamily: bodyFontStack, color: "#555" }}>
        <p>We couldn't open that link. Check your connection and try again.</p>
        <button
          onClick={() => { setFailed(false); setSlow(false); setAttempt((n) => n + 1); }}
          style={{ minHeight: 44, padding: "6px 16px", border: "1px solid #8a8a8a", borderRadius: 6, background: "#fff", fontSize: 14, cursor: "pointer" }}
        >
          Try again
        </button>
        <p>
          <a href="/" style={{ color: "#1d4ed8", display: "inline-block", minHeight: 44, lineHeight: "44px" }}>
            Continue to the site
          </a>
        </p>
      </div>
    );
  }
  return (
    <div role="status" style={{ padding: 32, textAlign: "center", fontFamily: bodyFontStack, color: "#555" }}>
      Taking you there…
      {slow && (
        <p style={{ marginTop: 16 }}>
          <a href="/" style={{ color: "#1d4ed8", display: "inline-block", minHeight: 44, lineHeight: "44px" }}>
            Continue to the site
          </a>
        </p>
      )}
    </div>
  );
}
