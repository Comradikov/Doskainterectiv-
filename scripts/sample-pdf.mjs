import { jsPDF } from 'jspdf';
import { writeFileSync } from 'node:fs';

const file = new jsPDF();
for (let i = 1; i <= 2; i++) {
  if (i === 2) file.addPage();
  file.setTextColor('#271d48');
  file.setFont('helvetica', 'bold');
  file.setFontSize(25);
  file.text(i === 1 ? 'Quadratic functions' : 'Practice', 20, 25);
  file.setFont('helvetica', 'normal');
  file.setFontSize(13);
  file.text(
    i === 1 ? 'The shape and roots of a parabola' : 'Plot both functions and mark their intersections.',
    20,
    37,
  );
  file.setDrawColor('#8973dd');
  file.setLineWidth(0.65);
  file.line(20, 43, 190, 43);
  file.setFontSize(18);
  file.text(i === 1 ? 'y = x^2 - 2x - 3' : 'y = x^2 - 4        y = x + 2', 20, 59);
  file.setDrawColor('#e5e0f3');
  file.setLineWidth(0.2);
  for (let x = 20; x <= 190; x += 5) file.line(x, 72, x, 172);
  for (let y = 72; y <= 172; y += 5) file.line(20, y, 190, y);
  file.setDrawColor('#78819b');
  file.setLineWidth(0.4);
  file.line(20, 130, 190, 130);
  file.line(100, 72, 100, 172);
  if (i === 1) {
    let prev = null;
    file.setDrawColor('#684ce2');
    file.setLineWidth(0.75);
    for (let x = -4; x <= 6; x += 0.05) {
      const pt = [100 + x * 12, 130 - (x * x - 2 * x - 3) * 4];
      if (prev && pt[1] > 72 && prev[1] > 72) file.line(...prev, ...pt);
      prev = pt;
    }
  }
  file.setFontSize(11);
  file.text('Doska / ' + i, 20, 270);
}
writeFileSync('public/examples/quadratic.pdf', Buffer.from(file.output('arraybuffer')));
