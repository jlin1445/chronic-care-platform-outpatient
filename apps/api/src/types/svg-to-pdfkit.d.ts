declare module 'svg-to-pdfkit' {
  interface SvgToPdfOptions {
    width?: number;
    height?: number;
    preserveAspectRatio?: string;
  }
  const SVGtoPDF: (
    doc: unknown,
    svg: string,
    x: number,
    y: number,
    options?: SvgToPdfOptions,
  ) => void;
  export default SVGtoPDF;
}
