// Render only complete budget headings and the percentage supplied by the tool.
// Older replies without markers remain readable as plain text.
export function AgentBudgetMessage({ message }: { message: string }) {
  return (
    <div className="agent-budget">
      {message
        .trimEnd()
        .split(/\n{2,}/)
        .map((block, index) => {
          const lines = block.split("\n");
          const title = lines[0].match(/^\*\*([^*]+)\*\*$/)?.[1];
          return (
            <div
              key={index}
              style={{ marginBlock: "0.65rem", overflowWrap: "anywhere" }}
            >
              {lines.map((line, i) => {
                const percent = line.match(/^• Consumo: (\d+(?:,\d+)?)%$/)?.[1];
                return (
                  <div key={i}>
                    {i === 0 && title ? <strong>{title}</strong> : line}
                    {percent && (
                      <progress
                        aria-label={"Consumo de " + title}
                        value={Number(percent.replace(",", "."))}
                        max={100}
                        style={{
                          display: "block",
                          width: "100%",
                          height: "0.5rem",
                          accentColor: "var(--primary, #22775e)",
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
    </div>
  );
}
