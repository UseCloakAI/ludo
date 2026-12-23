// ARSA host-physics adapter. Each pooled Wasm instance owns one character.
use arsa_core::{
    glam::{Mat3, Quat, Vec3},
    ArsaWorld, BoneId, CoordinateSpace,
};
use std::cell::RefCell;

// ARSA BoneId order, endpoints in Vela's RAG_PTS. Hands and head
// share their last segment because the host has no finger or face nodes.
const LINKS: [(usize, usize); 17] = [
    (0, 1),
    (1, 2),
    (2, 3),
    (3, 4),
    (3, 4),
    (5, 6),
    (6, 7),
    (6, 7),
    (8, 9),
    (9, 10),
    (9, 10),
    (11, 12),
    (12, 13),
    (13, 14),
    (15, 16),
    (16, 17),
    (17, 18),
];
struct Brain {
    world: ArsaWorld,
    // Packed xyz positions, previous positions, then output displacements.
    io: [[f32; 3]; 57],
}
thread_local! {
 static BRAIN: RefCell<Brain> = RefCell::new(Brain {world: ArsaWorld::new(),io:[[0.;3];57]});
}

#[no_mangle]
pub extern "C" fn reset() -> *mut [f32; 3] {
    BRAIN.with_borrow_mut(|b| {
        b.world = ArsaWorld::new();
        b.world.spawn_ragdoll(Vec3::ZERO);
        b.world.set_all_ragdolls_auto_get_up(false);
        b.io.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn tick(dt: f32, elapsed: f32, bone: u32, severity: f32, shock: u32) {
    BRAIN.with_borrow_mut(|b| {
        let w = &mut b.world;
        if shock != 0 {
            w.set_ragdoll_status(0, arsa_core::StatusEffect::Electrocuted, 0.8, 0.85);
        }
        if severity > 0. {
            if let Some(id) = BoneId::from_u8(bone as u8) {
                w.ragdolls[0].register_hit(id, Vec3::ZERO, severity, 0.);
            }
        }
        let p = |i: usize| Vec3::from_array(b.io[i]);
        // +X points to the character's left. Use hips for yaw even mid-tumble.
        let x = (p(11) - p(15))
            .with_y(0.)
            .try_normalize()
            .unwrap_or(Vec3::X);
        let yaw = Quat::from_mat3(&Mat3::from_cols(x, Vec3::Y, x.cross(Vec3::Y)));
        for (i, &(a, c)) in LINKS.iter().enumerate() {
            let body = &mut w.bodies[i];
            let axis = match i {
                0..=4 => Vec3::Y,
                13 | 16 => Vec3::Z,
                _ => Vec3::NEG_Y,
            };
            let distal = match i {
                3 => 0.14,
                4 => 0.65,
                7 | 10 => 1.,
                _ => 0.5,
            };
            let center = |off| p(a + off).lerp(p(c + off), distal);
            body.position = center(0);
            body.linear_velocity = (body.position - center(19)) / dt;
            let direction = |off| {
                (p(c + off) - p(a + off))
                    .try_normalize()
                    .unwrap_or(yaw * axis)
            };
            let dir = direction(0);
            body.orientation = Quat::from_rotation_arc(yaw * axis, dir) * yaw;
            body.angular_velocity = direction(19).cross(dir) / dt;
        }
        w.step_brain_only(elapsed);
        let torques = w
            .compute_host_joint_torques(0, CoordinateSpace::ArsaRightHandedYUp)
            .unwrap();
        let mut delta = [Vec3::ZERO; 19];
        for (joint, t) in w.joints.iter().zip(torques) {
            // Convert each motor torque to an equal/opposite pair of endpoint
            // forces on each link. Limit short links near a folded joint.
            for (index, torque) in [(joint.child, t), (joint.parent, -t)] {
                let (a, c) = LINKS[index];
                let arm = p(c) - p(a);
                let f = torque.cross(arm) / arm.length_squared().max(0.04);
                delta[c] += f;
                delta[a] -= f;
            }
        }
        for (out, f) in b.io[38..].iter_mut().zip(delta) {
            *out = (f * dt * dt).clamp_length_max(0.018).to_array();
        }
    });
}
