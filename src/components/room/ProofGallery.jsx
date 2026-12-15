"use client";

/** Renders a proof payload with the right element for its media type. */
function ProofMedia({ data, mediaType, className = "" }) {
  if (!data) return null;
  if (mediaType === "video") {
    return <video src={data} controls className={`mx-auto max-h-80 w-full rounded-xl ${className}`} />;
  }
  if (mediaType === "voice") {
    return <audio src={data} controls preload="metadata" className={`mx-auto w-full max-w-md ${className}`} />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={data} alt="Dare proof" className={`mx-auto max-h-80 rounded-xl ${className}`} />;
}

/**
 * Renders a whole proof submission: a multi-item gallery when the
 * submission carries `items` (multi-image proofs), otherwise the
 * legacy single payload (`data` + `mediaType`, or lastProof's `image`).
 */
function ProofGallery({ items, data, mediaType }) {
  const list = Array.isArray(items) && items.length
    ? items
    : (data ? [{ data, mediaType: mediaType || "photo" }] : []);
  if (!list.length) return null;
  if (list.length === 1) {
    return <ProofMedia data={list[0].data} mediaType={list[0].mediaType || mediaType || "photo"} />;
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      {list.map((item, i) => (
        <ProofMedia
          key={i}
          data={item.data}
          mediaType={item.mediaType || "photo"}
          className="h-40 w-full object-cover"
        />
      ))}
    </div>
  );
}

export default ProofGallery;
export { ProofMedia };
