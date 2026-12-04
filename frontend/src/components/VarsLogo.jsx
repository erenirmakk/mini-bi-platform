export default function VarsLogo({ compact = false }) {
  if (compact) {
    return (
      <div className="w-10 h-10 bg-[#143C67] rounded-tl-[12px] rounded-br-[12px] rounded-tr-[3px] rounded-bl-[3px] border border-white/25 shadow-md px-1 py-1 flex flex-col items-center justify-between select-none shrink-0">
        <img
          src="/sbb-arma-white.png"
          onError={(e) => {
            if (e.currentTarget.dataset.step !== '1' && e.currentTarget.dataset.step !== '2') {
              e.currentTarget.dataset.step = '1';
              e.currentTarget.src = '/sbb-logo-white.png';
            } else if (e.currentTarget.dataset.step === '1') {
              e.currentTarget.dataset.step = '2';
              e.currentTarget.src = '/sbb-logo.png';
              e.currentTarget.className = 'h-[19px] w-auto object-contain brightness-0 invert';
            } else {
              e.currentTarget.style.display = 'none';
            }
          }}
          alt="SBB"
          className="h-[20px] w-auto object-contain"
        />
        <span className="block text-[9.5px] font-extrabold tracking-[0.06em] pl-[0.06em] text-white leading-none">
          VARS
        </span>
      </div>
    );
  }

  return (
    <div className="w-[132px] h-[132px] bg-[#143C67] rounded-tl-[34px] rounded-br-[34px] rounded-tr-[6px] rounded-bl-[6px] border border-white/20 shadow-2xl px-3 pt-2.5 pb-2.5 flex flex-col items-center justify-between select-none">
      <div className="flex-1 flex items-center justify-center w-full overflow-hidden">
        <img
          src="/sbb-arma-white.png"
          onError={(e) => {
            if (e.currentTarget.dataset.step !== '1' && e.currentTarget.dataset.step !== '2') {
              e.currentTarget.dataset.step = '1';
              e.currentTarget.src = '/sbb-logo-white.png';
            } else if (e.currentTarget.dataset.step === '1') {
              e.currentTarget.dataset.step = '2';
              e.currentTarget.src = '/sbb-logo.png';
              e.currentTarget.className = 'h-[66px] w-auto object-contain brightness-0 invert';
            } else {
              e.currentTarget.style.display = 'none';
            }
          }}
          alt="Samsun Büyükşehir Belediyesi Arması"
          className="h-[68px] w-auto object-contain"
        />
      </div>
      <span className="block text-[33px] font-extrabold tracking-[0.06em] pl-[0.06em] text-white leading-none">
        VARS
      </span>
    </div>
  );
}
