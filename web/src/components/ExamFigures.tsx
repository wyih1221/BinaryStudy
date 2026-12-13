export function ExamFigures({ figures }: { figures?: string[] }) {
  return figures?.map((svg, index) => (
    <img key={index} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
      alt={`题目附图 ${index + 1}`} style={{ display: 'block', maxWidth: '100%', height: 'auto', marginBlock: 8 }} />
  ))
}
