import { Link } from "react-router";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <img src="/brand/icon-192.png" alt="" className="size-20 rounded-full" />
      <h1 className="text-2xl font-bold text-navy-800">الصفحة دي مش موجودة</h1>
      <p className="text-muted">يمكن اللينك غلط أو الصفحة اتشالت.</p>
      <Link to="/" className="btn-primary">رجوع للرئيسية</Link>
    </div>
  );
}
