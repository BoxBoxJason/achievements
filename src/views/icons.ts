import * as vscode from "vscode";
import path from "path";
import { webview } from "./viewconst";

export interface PostMessage {
  command: string;
  data: unknown;
}

export function getWebviewImageUri(
  context: vscode.ExtensionContext,
  webview: vscode.Webview,
  relativePath: string,
): vscode.Uri {
  const imagePath = vscode.Uri.file(
    path.join(context.extensionPath, relativePath),
  );

  return webview.asWebviewUri(imagePath);
}

export function getPackagedImages(
  context: vscode.ExtensionContext,
  view: vscode.Webview,
): { [key: string]: string } {
  const images: { [key: string]: string } = {};

  // Merge all flat icons maps
  const iconsMap: Record<string, string[]> = Object.assign(
    {},
    webview.icons.pusheen,
    ...Object.values(webview.icons.achievements),
  );

  for (const key in iconsMap) {
    images[key] = getWebviewImageUri(
      context,
      view,
      path.join("assets", ...iconsMap[key]),
    ).toString();
  }

  return images;
}
