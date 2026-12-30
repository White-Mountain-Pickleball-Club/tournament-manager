import { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { bodyFontStack } from "../../lib/publicTheme";
import { LoadRetry } from "../../components/LoadRetry";

// /s/:slug — counts the click and sends the visitor to wherever the shortcut
// points now. A turned-off shortcut lands on its tournament page (decided in
// the database); an unknown name goes to the site home. Never an error page.
export default function ShareLinkRedirectPage() {
  const { slug } = useParams<{ slug: string }>();
  const [target, setTarget] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      const { data, error } = await supabase.rpc("follow_share_link", { p_slug: slug ?? "" });
      if (!live) return;
      if (error) {
        console.warn("follow_share_link failed", error.message);
        setFailed(true);
        setRetrying(false);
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
      <div style={{ padding: 32, maxWidth: 480, margin: "0 auto", fontFamily: bodyFontStack }}>
        <LoadRetry
          text="We couldn't open that link. Check your connection and try again."
          retrying={retrying}
          onRetry={() => { setRetrying(true); setAttempt((n) => n + 1); }}
        />
        <a href="/" style={{ color: "#1d4ed8", display: "inline-block", minHeight: 44, lineHeight: "44px" }}>
          Continue to the site
        </a>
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
