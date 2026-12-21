import "./globals.css";
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import { AuthProvider } from "@/src/context/AuthContext";
import { ErpProvider } from "@/src/context/ErpContext";

// Display: grotesca de tracking cerrado. En mayúsculas espaciadas reproduce el
// registro de los títulos de sección de dakadominicana.com.
// Archivo va local (subconjunto latin, variable 500–700): Google la sirve con URLs
// /l/font?kit=… sin extensión y next/font/google de Next 16.0.x no sabe leerlas.
const archivo = localFont({
  src: "./fonts/archivo-latin-500-700.woff2",
  weight: "500 700",
  display: "swap",
  variable: "--font-archivo",
});

const geist = Geist({
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-geist",
});

// Cifras tabulares: montos, NCF y cantidades se alinean en columna.
const geistMono = Geist_Mono({
  weight: ["400", "500"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  title: "Daka ERP",
  description: "Sistema de facturación y control de obra de Daka Dominicana.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body
        className={`${archivo.variable} ${geist.variable} ${geistMono.variable} font-sans antialiased`}
        suppressHydrationWarning={true}
      >
        <AuthProvider>
          <ErpProvider>{children}</ErpProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
