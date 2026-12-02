// Lets the preview import pictures.
declare module "*.png" {
  const url: string;
  export default url;
}
