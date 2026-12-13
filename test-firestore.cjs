async function run() {
  const res = await fetch('http://localhost:3000/api/grading/diagnostics', {
    method: 'GET'
  });
  console.log(await res.text());
}
run();
