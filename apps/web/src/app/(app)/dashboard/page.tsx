// Dashboard page — M1 placeholder inside the ported Postiz shell.
// M3 replaces this with the ported Postiz calendar dashboard
// (month/week/day/list views + drag-reschedule).

export default function DashboardPage() {
  return (
    <div className="flex flex-1 flex-col bg-newBgColor min-h-0 p-[20px] mobile:p-[12px]">
      <div className="rounded-[12px] bg-newBgColorInner p-[20px]">
        <h2 className="text-[20px] font-[600] text-newTextColor">
          Dashboard
        </h2>
        <p className="mt-[8px] text-textItemBlur text-[13px]">
          Overview of your posts and connections. The Postiz-style calendar
          dashboard lands here in M3.
        </p>
        <div className="mt-[12px] rounded-[8px] bg-newColColor p-[16px] text-[13px] text-newTableText">
          <p className="mb-[4px] font-[600]">M1 Foundation — in place:</p>
          <ul className="list-disc pl-[16px]">
            <li>Postiz theme tokens + dark/light toggle (persisted)</li>
            <li>Postiz app shell with icon sidebar (mobile drawer)</li>
            <li>Auth against the NestJS backend</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
