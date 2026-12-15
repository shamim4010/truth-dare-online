/** Soft page-to-page transition (re-mounts on every navigation).
 * Pure CSS (td-page-in in globals-3.css) instead of framer-motion:
 * same fade/rise, no JS animation work on low-end phones. */
export default function Template({ children }) {
  return <div className="td-page-in">{children}</div>;
}
