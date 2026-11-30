-- Sripadha Infrawish — add the home page's locations as projects in the admin
-- Run once in the Supabase SQL Editor. Safe to re-run: a project is only added if no
-- live project with the same name exists yet.

insert into public.sripadhainfrawish_projects (env, name, location, status, description)
select 'production', v.name, v.location, v.status, v.description
from (values
  ('Whitefield – Soukya Road', 'Whitefield, Bengaluru', 'ongoing',
   'The next Whitefield — close to the IT hub and Hope Farm metro station. Sripadha Infrawish has supported the acquisition of more than 30 acres here.'),
  ('Siddapura – Whitefield', 'Siddapura, Whitefield, Bengaluru', 'ongoing',
   'Part of Whitefield — Bengaluru''s Grade-A office hub, connected by metro. Supported the acquisition of 12+ acres of land, with a Joint Development Agreement (JDA) given to a Tier-1 builder.'),
  ('Gunjur – 150 Feet Road', 'Gunjur, Bengaluru', 'ongoing',
   'The closest high-rise hub to the Outer Ring Road, Marathahalli and Bellandur. Involved in more than 30 acres of land acquisition.'),
  ('Sarjapur', 'Sarjapur, Bengaluru', 'ongoing',
   'The recent growth in Sarjapur laid our foundation stone in real estate. Supported the acquisition of 10+ acres across Sarjapur, Kodathi and Kommasandra, and multiple further land acquisitions along Sarjapur Road.'),
  ('Kodathi', 'Kodathi, Bengaluru', 'ongoing',
   'Between the Outer Ring Road tech cluster and Sarjapur Road — twin-corridor connectivity. Part of the 10+ acre acquisition we supported across Sarjapur, Kodathi and Kommasandra.'),
  ('Kommasandra', 'Kommasandra, Bengaluru', 'ongoing',
   'Off the Sarjapur belt, within reach of key employment catchments. Part of the 10+ acre acquisition we supported across Sarjapur, Kodathi and Kommasandra.'),
  ('Gattahalli', 'Gattahalli, Bengaluru', 'ongoing',
   'A quiet pocket in South-East Bengaluru gaining relevance from its proximity to Sarjapur Road employment nodes, schools and upcoming infrastructure investments. Sripadha Infrawish has supported the acquisition of 40+ acres of land here.'),
  ('Hoskote', 'Hoskote, Bengaluru', 'upcoming',
   'East Bengaluru on Old Madras Road (NH-75), beyond Whitefield — one of the city''s latest growth corridors. Proposals are under way to procure land here.'),
  ('Ajna – Chikkaballapur', 'Chikkaballapura, near Isha Foundation and NH 44', 'upcoming',
   '18+ acres of resort-themed farmland in Chikkaballapura, set beside a tranquil lake with a canal flowing along its edge. A calm, nature-led setting for wellness living, just minutes from Isha Foundation and NH 44.')
) as v(name, location, status, description)
where not exists (
  select 1 from public.sripadhainfrawish_projects p
  where p.env = 'production' and p.name = v.name
);
