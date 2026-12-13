// Vite 的 ?raw 把文件内容当字符串导进来
declare module "*?raw" {
  const text: string;
  export default text;
}
