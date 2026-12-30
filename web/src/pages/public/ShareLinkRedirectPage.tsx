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

  useEffect(() => {
    let live = true;
    void (async () => {
      const { data, error } = await supabase.rpc("follow_share_link", { p_slug: slug ?? "" });
      if (!live) return;
      if (error) console.warn("follow_share_link failed", error.message);
      setTarget(!error && data && data.startsWith("/t/") ? data : "/");
    })();
    return () => {
      live = false;
    };
  }, [slug]);

  if (target) return <Navigate to={target} replace />;
  return (
    <div role="status" style={{ padding: 32, textAlign: "center", fontFamily: bodyFontStack, color: "#555" }}>
      Taking you there…
    </div>
  );
}
