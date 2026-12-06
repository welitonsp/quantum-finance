/** Decorative, static backdrop: no animation loop or pointer listeners. */
export default function QuantumBackground() {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0"
      style={{
        background: 'radial-gradient(ellipse at 85% 0%, rgba(0, 230, 138, 0.045), transparent 55%)',
      }}
    />
  );
}
