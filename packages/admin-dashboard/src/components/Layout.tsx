import { Link, useLocation } from "react-router-dom";
import { LayoutGrid, Zap, Layers, Cpu, Package, Beaker, Truck, Settings } from "lucide-react";

interface LayoutProps {
  children: React.ReactNode;
}

export default function Layout({ children }: LayoutProps) {
  const location = useLocation();

  const navItems = [
    { path: "/", label: "Overview", icon: LayoutGrid },
    { path: "/infrastructure", label: "Infrastructure", icon: Zap },
    { path: "/design", label: "Design", icon: Layers },
    { path: "/fabrication", label: "Fabrication", icon: Cpu },
    { path: "/packaging", label: "Packaging", icon: Package },
    { path: "/testing", label: "Testing", icon: Beaker },
    { path: "/product", label: "Product", icon: Truck },
  ];

  return (
    <div className="flex h-screen bg-gray-900 text-gray-100">
      {/* Sidebar */}
      <div className="w-64 border-r border-gray-700 bg-gray-800">
        {/* Logo */}
        <div className="border-b border-gray-700 p-6">
          <h1 className="text-xl font-bold text-blue-400">TeraFab TCL</h1>
          <p className="mt-1 text-sm text-gray-400">Coordination Layer</p>
        </div>

        {/* Navigation */}
        <nav className="space-y-1 p-4">
          {navItems.map(({ path, label, icon: Icon }) => (
            <Link
              key={path}
              to={path}
              className={`flex items-center gap-3 rounded-lg px-4 py-2 text-sm transition-colors ${
                location.pathname === path
                  ? "bg-blue-600 text-white"
                  : "text-gray-300 hover:bg-gray-700"
              }`}
            >
              <Icon size={20} />
              {label}
            </Link>
          ))}
        </nav>
      </div>

      {/* Main Content */}
      <div className="flex flex-1 flex-col">
        {/* Header */}
        <div className="border-b border-gray-700 bg-gray-800 px-8 py-4">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold">{getPageTitle(location.pathname)}</h2>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2 rounded-lg bg-gray-700 px-3 py-1 text-sm text-gray-300">
                <div className="h-2 w-2 rounded-full bg-green-500"></div>
                Real-time Connected
              </div>
            </div>
          </div>
        </div>

        {/* Page Content */}
        <div className="flex-1 overflow-auto">{children}</div>
      </div>
    </div>
  );
}

function getPageTitle(path: string): string {
  const titles: Record<string, string> = {
    "/": "Overview",
    "/infrastructure": "Infrastructure (L1)",
    "/design": "Design & Architecture (L2)",
    "/fabrication": "Core Fabrication (L3)",
    "/packaging": "Advanced Packaging (L4)",
    "/testing": "Testing & Qualification (L5)",
    "/product": "Product Ecosystem (L6)",
  };
  return titles[path] || "TeraFab Coordination Layer";
}
