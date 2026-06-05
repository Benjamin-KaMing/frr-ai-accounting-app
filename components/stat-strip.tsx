type StatStripProps = {
  stats: string[][];
};

export function StatStrip({ stats }: StatStripProps) {
  return (
    <section className="statStrip" aria-label="Workflow summary">
      {stats.map(([label, value]) => (
        <div className="stat" key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </section>
  );
}
