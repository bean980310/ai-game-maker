import { useEffect, useState } from "react";
import { fetchAssetPreview } from "../lib/jobs";

/**
 * Lazily loads a project image as an inline data URL. Missing assets simply
 * render nothing so cards stay usable while art is being generated.
 */
export function CardArt({
  root,
  logicalPath,
  className,
}: {
  root: string;
  logicalPath: string | null | undefined;
  className: string;
}) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setUrl(null);
    if (!logicalPath) return;
    void fetchAssetPreview(root, logicalPath)
      .then((preview) => {
        if (!cancelled) setUrl(preview);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [root, logicalPath]);

  if (!url) return null;
  return <img className={className} src={url} alt="" />;
}
