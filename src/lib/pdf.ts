import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { generateTreasurerDigitalSignature } from './digitalSignature.ts';
import { formatPeriode, formatRupiah, getSafeLogoSrc } from '../shared/payroll.ts';
import type { PayrollSettings, PayrollSlip } from '../shared/types.ts';

async function loadLogoPngForPdf(src: string): Promise<string | null> {
  if (typeof window === 'undefined' || !src) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 3000);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const size = 240;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.clearRect(0, 0, size, size);
        const ratio = Math.min(size / (img.width || size), size / (img.height || size));
        const drawW = Math.round((img.width || size) * ratio);
        const drawH = Math.round((img.height || size) * ratio);
        const offsetX = Math.round((size - drawW) / 2);
        const offsetY = Math.round((size - drawH) / 2);
        ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

export async function downloadSlipGajiPdf(
  slip: PayrollSlip,
  settings: PayrollSettings
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const periode = formatPeriode(slip.bulan, slip.tahun);
  const [logoPng, digitalSig] = await Promise.all([
    loadLogoPngForPdf(getSafeLogoSrc(settings.logoYayasan)),
    generateTreasurerDigitalSignature(slip, settings),
  ]);

  // Header Kop Yayasan
  doc.setFillColor(6, 95, 70);
  doc.rect(14, 12, 182, 25, 'F');

  if (logoPng) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(17, 14.5, 20, 20, 2, 2, 'F');
    doc.addImage(logoPng, 'PNG', 18, 15.5, 18, 18);
  }

  const textCenterX = logoPng ? 115 : 105;
  const maxTextW = logoPng ? 148 : 172;

  doc.setTextColor(209, 250, 229);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(settings.namaYayasan.toUpperCase(), textCenterX, 18.5, {
    align: 'center',
    maxWidth: maxTextW,
  });

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text(
    (settings.namaLembaga || settings.namaYayasan).toUpperCase(),
    textCenterX,
    24.5,
    {
      align: 'center',
      maxWidth: maxTextW,
    }
  );

  const contactParts = [
    settings.alamatYayasan,
    settings.teleponYayasan ? `Telp: ${settings.teleponYayasan}` : '',
    settings.emailYayasan ? `Email: ${settings.emailYayasan}` : '',
  ].filter(Boolean);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.text(contactParts.join(' · '), textCenterX, 30.5, {
    align: 'center',
    maxWidth: maxTextW,
  });

  // Title
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('SLIP GAJI PEGAWAI & GURU', 105, 45, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Periode Penggajian: ${periode}`, 105, 50.5, { align: 'center' });

  doc.setDrawColor(203, 213, 225);
  doc.line(14, 54, 196, 54);

  // Identity block
  doc.setFontSize(9);
  const leftMeta = [
    ['Nama Pegawai', `: ${slip.employee.namaLengkap}`],
    ['NIY', `: ${slip.employee.niy || '-'}`],
    ['Unit / Jabatan', `: ${slip.employee.unit} — ${slip.employee.jabatan}`],
    ['Uraian Tunj. Jabatan', `: ${slip.uraianTunjanganJabatan || '-'}`],
  ];
  const rightMeta = [
    ['TMT / Masa Kerja', `: ${slip.employee.tmt || '-'} (${slip.employee.masaKerja || '-'})`],
    ['Pendidikan', `: ${slip.employee.pendidikan || '-'}`],
    ['Beban Mengajar', `: ${slip.employee.jpPerPekan} JP / Pekan`],
    ['No. HP / WhatsApp', `: ${slip.employee.noHp}`],
  ];

  let y = 60;
  leftMeta.forEach(([k, v], i) => {
    doc.setFont('helvetica', 'bold');
    doc.text(k, 14, y);
    doc.setFont('helvetica', 'normal');
    doc.text(v, 48, y);

    const [rk, rv] = rightMeta[i];
    doc.setFont('helvetica', 'bold');
    doc.text(rk, 112, y);
    doc.setFont('helvetica', 'normal');
    doc.text(rv, 144, y);
    y += 5.2;
  });

  // Attendance Summary strip
  y += 2;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.rect(14, y, 182, 13, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text('Rekap Kehadiran Bulan Ini:', 17, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Tepat Waktu: ${slip.attendance.jumlahAbsenTepatWaktu} hr  |  Terlambat: ${slip.attendance.jumlahTerlambat}×  |  Izin: ${slip.attendance.jumlahIzin} hr  |  Sakit: ${slip.attendance.jumlahSakit} hr  |  Ketidakhadiran (Potong): ${slip.attendance.jumlahKetidakhadiran} hr`,
    17,
    y + 10
  );

  // Penghasilan Table
  y += 16;
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    headStyles: {
      fillColor: [6, 95, 70],
      textColor: 255,
      fontSize: 8.6,
      fontStyle: 'bold',
      cellPadding: 1.8,
    },
    bodyStyles: { fontSize: 8.4, textColor: [15, 23, 42], cellPadding: 1.7 },
    columnStyles: {
      0: { cellWidth: 108 },
      1: { cellWidth: 36, halign: 'center' },
      2: { cellWidth: 38, halign: 'right' },
    },
    head: [['A. RINCIAN PENGHASILAN', 'Volume / Ket.', 'Nominal']],
    body: [
      ['1. Gaji Pokok', 'Bulanan', formatRupiah(slip.gajiPokok)],
      [
        `2. Tunjangan Jabatan (${slip.uraianTunjanganJabatan || '-'})`,
        'Tetap',
        formatRupiah(slip.tunjanganJabatan),
      ],
      ['3. Tunjangan Pengajar Al-Qur’an (BTHQ)', 'Tetap', formatRupiah(slip.tunjanganBthq)],
      [
        '4. Tunjangan Kinerja (Honor Tepat Waktu)',
        `${slip.attendance.jumlahAbsenTepatWaktu} hr × ${formatRupiah(settings.tarifTepatWaktu)}`,
        formatRupiah(slip.tunjanganKinerja),
      ],
      [
        '5. Jam Pengganti (Penambah Gaji)',
        `${slip.jumlahJamPengganti} jam × ${formatRupiah(slip.tarifJamPengganti)}`,
        formatRupiah(slip.tunjanganJamPengganti),
      ],
      [
        { content: 'Total Gaji Kotor', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
        { content: '', styles: { fillColor: [248, 250, 252] } },
        {
          content: formatRupiah(slip.totalGajiKotor),
          styles: { fontStyle: 'bold', fillColor: [248, 250, 252] },
        },
      ],
      [
        '6. Harga / Tunjangan Beras',
        slip.statusBeras10Kg ? 'Diambil Beras 10 Kg' : 'Konversi Uang',
        formatRupiah(slip.hargaBeras),
      ],
      [
        {
          content: 'Total Gaji Kotor + Harga Beras (A)',
          styles: { fontStyle: 'bold', fillColor: [236, 253, 245] },
        },
        { content: '', styles: { fillColor: [236, 253, 245] } },
        {
          content: formatRupiah(slip.gajiKotorPlusBeras),
          styles: { fontStyle: 'bold', fillColor: [236, 253, 245] },
        },
      ],
    ],
  });

  // Potongan Table
  const afterIncomeY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 150) + 4;

  autoTable(doc, {
    startY: afterIncomeY,
    margin: { left: 14, right: 14 },
    theme: 'grid',
    headStyles: {
      fillColor: [180, 83, 9],
      textColor: 255,
      fontSize: 8.6,
      fontStyle: 'bold',
      cellPadding: 1.8,
    },
    bodyStyles: { fontSize: 8.4, textColor: [15, 23, 42], cellPadding: 1.7 },
    columnStyles: {
      0: { cellWidth: 108 },
      1: { cellWidth: 36, halign: 'center' },
      2: { cellWidth: 38, halign: 'right' },
    },
    head: [['B. RINCIAN POTONGAN', 'Volume / Tarif', 'Nominal']],
    body: [
      [
        '1. Potongan Ketidakhadiran',
        `${slip.attendance.jumlahKetidakhadiran} hr × ${formatRupiah(settings.tarifKetidakhadiran)}`,
        formatRupiah(slip.potonganKetidakhadiran),
      ],
      [
        '2. Potongan Keterlambatan (Absen)',
        `${slip.attendance.jumlahTerlambat}× × ${formatRupiah(settings.tarifTerlambat)}`,
        formatRupiah(slip.potonganKeterlambatan),
      ],
      [
        '3. Potongan Sertifikasi (dari Gaji Pokok)',
        `${Math.round(slip.employee.persentasePotonganSertifikasi * 100)}% × Gapok`,
        formatRupiah(slip.potonganSertifikasi),
      ],
      [
        '4. Potongan Jam Meninggalkan',
        `${slip.jumlahJamMeninggalkan} jam × ${formatRupiah(slip.tarifJamMeninggalkan)}`,
        formatRupiah(slip.potonganJamMeninggalkan),
      ],
      [
        {
          content: 'Total Potongan (B)',
          styles: { fontStyle: 'bold', fillColor: [254, 243, 199] },
        },
        { content: '', styles: { fillColor: [254, 243, 199] } },
        {
          content: formatRupiah(slip.totalPotongan),
          styles: { fontStyle: 'bold', fillColor: [254, 243, 199] },
        },
      ],
    ],
  });

  // Final Net Summary
  const afterDeductionY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 205) + 6;

  const boxHeight = slip.statusBeras10Kg ? 25 : 18;
  doc.setFillColor(15, 23, 42);
  doc.rect(14, afterDeductionY, 182, boxHeight, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('TOTAL GAJI (A - B)', 18, afterDeductionY + 6.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(formatRupiah(slip.gajiDiterima), 192, afterDeductionY + 6.5, {
    align: 'right',
  });

  if (slip.statusBeras10Kg) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(253, 230, 138);
    doc.text('Dikurangi Harga Beras (Dijadikan Beras 10 Kg)', 18, afterDeductionY + 13);
    doc.text(`-${formatRupiah(slip.potonganKonversiBeras)}`, 192, afterDeductionY + 13, {
      align: 'right',
    });

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('TOTAL GAJI YANG DIUANGKAN (TUNAI + BERAS 10 KG)', 18, afterDeductionY + 20.5);
    doc.setFontSize(12);
    doc.text(formatRupiah(slip.gajiDiterimaUangTunai), 192, afterDeductionY + 20.5, {
      align: 'right',
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('TOTAL GAJI YANG DIUANGKAN (TUNAI)', 18, afterDeductionY + 13.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text(formatRupiah(slip.gajiDiterimaUangTunai), 192, afterDeductionY + 13.5, {
      align: 'right',
    });
  }

  // Signature block with automatic treasurer digital QR barcode
  let sigY = afterDeductionY + boxHeight + 9;
  if (sigY + 38 > 286) {
    doc.addPage();
    sigY = 20;
  }

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const kotaLabel = settings.kotaYayasan || 'Bone-Bone';
  const rightColX = 134;
  doc.text(
    `${kotaLabel}, ${new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })}`,
    rightColX,
    sigY
  );
  doc.text('Penerima,', 24, sigY + 5);
  doc.text('Bendahara Yayasan,', rightColX, sigY + 5);

  // Digital signature QR stamp box
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(167, 243, 208);
  doc.roundedRect(rightColX, sigY + 7.5, 62, 21.5, 1.5, 1.5, 'FD');

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.rect(rightColX + 1.8, sigY + 9.2, 18, 18, 'FD');
  doc.addImage(digitalSig.qrDataUrl, 'PNG', rightColX + 2.3, sigY + 9.7, 17, 17);

  doc.setTextColor(6, 95, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text('TANDA TANGAN DIGITAL', rightColX + 22, sigY + 13);

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.4);
  doc.text('Ditandatangani secara elektronik', rightColX + 22, sigY + 16.8);
  doc.text('oleh Bendahara Yayasan.', rightColX + 22, sigY + 20);

  doc.setTextColor(15, 23, 42);
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.5);
  doc.text(digitalSig.verificationCode, rightColX + 22, sigY + 25);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(slip.employee.namaLengkap, 24, sigY + 34.5);
  doc.text(settings.namaBendahara, rightColX, sigY + 34.5);

  const safeName = slip.employee.namaLengkap.replace(/[^a-zA-Z0-9]+/g, '_');
  const safePeriode = periode.replace(/\s+/g, '_');
  doc.save(`Slip_Gaji_${safeName}_${safePeriode}.pdf`);
}
